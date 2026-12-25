// src/common/ai/documents/generated-documents.service.ts
import { Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  AI_GENERATED_DOCUMENTS_SUBDIR,
  getAiGeneratedDocumentsDir,
} from '../../multer/multer.config';
import { AgentToolError } from '../tools/ai-tool.types';

export const GENERATED_DOCUMENT_MIME_TYPE = 'text/html';
export const MAX_GENERATED_DOCUMENT_HTML_LENGTH = 200_000;
export const MAX_GENERATED_DOCUMENT_CSS_LENGTH = 100_000;
const MAX_GENERATED_DOCUMENT_BASE_NAME_LENGTH = 80;

export interface GenerateDocumentInput {
  /** Body markup (or a full HTML document) for the generated file. */
  html: string;
  /** Optional CSS embedded in a style tag in the document head. */
  css?: string;
  /** Optional preferred download file name; normalized to a safe .html name. */
  fileName?: string;
}

export interface GeneratedDocumentCard {
  fileName: string;
  type: typeof GENERATED_DOCUMENT_MIME_TYPE;
  url: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractHtmlBody(html: string): string {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(html);
  if (bodyMatch) {
    return bodyMatch[1];
  }

  let content = html.replace(/<!DOCTYPE[^>]*>/gi, '');
  content = content.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '');
  content = content.replace(/<\/?html\b[^>]*>/gi, '');
  content = content.replace(/<\/?body\b[^>]*>/gi, '');
  return content;
}

const DANGEROUS_TAG_PATTERN =
  'script|style|iframe|object|embed|applet|template|noscript|svg|math|form|head|title|base|link|meta';

function decodeUrlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#([0-9]+);?/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&colon;?/gi, ':')
    .replace(/&tab;?/gi, '\t')
    .replace(/&newline;?/gi, '\n');
}

function isUnsafeUrlValue(value: string): boolean {
  const normalized = decodeUrlEntities(value)
    .replace(/[\u0000-\u0020\u007f]+/g, '')
    .toLowerCase();
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  );
}

function sanitizeHtmlOnce(input: string): string {
  let html = input;

  // Drop dangerous elements together with their contents.
  const pairedDangerous = new RegExp(
    `<(${DANGEROUS_TAG_PATTERN})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`,
    'gi',
  );
  html = html.replace(pairedDangerous, '');

  // Drop any remaining dangerous/self-closing tag.
  const singleDangerous = new RegExp(
    `<\\/?(${DANGEROUS_TAG_PATTERN})\\b[^>]*>`,
    'gi',
  );
  html = html.replace(singleDangerous, '');

  // Strip inline event handlers and srcdoc (always executable or markup).
  html = html.replace(
    /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    '',
  );
  html = html.replace(
    /\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    '',
  );

  // Neutralize scripting URLs in attributes. Control characters/whitespace
  // inside the scheme (e.g. "java\nscript:") and HTML entities (e.g.
  // "javascript&colon;") are decoded like a browser would before checking.
  html = html.replace(
    /\s+(href|src|xlink:href|action|formaction|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, _attribute, doubleQuoted, singleQuoted, bare) => {
      const value = String(doubleQuoted ?? singleQuoted ?? bare ?? '');
      return isUnsafeUrlValue(value) ? '' : match;
    },
  );

  // Sanitize inline CSS carried in style attributes, then re-quote safely.
  html = html.replace(
    /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_match, doubleQuoted, singleQuoted) => {
      const css = sanitizeGeneratedCss(
        String(doubleQuoted ?? singleQuoted ?? ''),
      );
      if (!css) return '';
      return ` style="${escapeHtml(css)}"`;
    },
  );

  return html;
}

/**
 * Removes active content from model-generated HTML before it is saved and
 * served from the uploads folder: scripts/styles/iframes/forms are dropped,
 * inline event handlers are stripped, and javascript/vbscript/data:text/html
 * URLs are removed. CSS supplied in style attributes is sanitized separately.
 *
 * Sanitization is repeated until stable so nested/malformed tags (for example
 * `<scr<script>ipt>`) cannot reassemble into a dangerous tag after one pass.
 */
export function sanitizeGeneratedHtml(input: string): string {
  let html = input.replace(/\r\n?/g, '\n');
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  for (let pass = 0; pass < 10; pass += 1) {
    const next = sanitizeHtmlOnce(html);
    if (next === html) break;
    html = next;
  }
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = sanitizeHtmlOnce(html);

  return html.trim();
}

/**
 * Removes CSS constructs that can load external resources, execute script in
 * legacy engines, or break out of the generated <style> block.
 */
export function sanitizeGeneratedCss(input: string): string {
  let css = input.replace(/\r\n?/g, '\n');
  css = css.replace(/<\/style/gi, '<\\/style');
  css = css.replace(/@import\b[^;]*(?:;|$)/gi, '');
  css = css.replace(/@charset\b[^;]*(?:;|$)/gi, '');
  css = css.replace(/expression\s*\(/gi, '');
  css = css.replace(/(?:javascript|vbscript)\s*:/gi, '');
  css = css.replace(/\bbehavior\s*:[^;}]*(?:;|}|$)/gi, '');
  css = css.replace(/-moz-binding\s*:[^;}]*(?:;|}|$)/gi, '');
  css = css.replace(
    /url\s*\(\s*(['"]?)\s*data\s*:\s*text\/html[^)]*\)/gi,
    'none',
  );
  return css.trim();
}

/** Normalizes a requested name to a safe ASCII .html basename. */
export function sanitizeGeneratedFileName(
  rawFileName?: string,
  now: Date = new Date(),
): string {
  const fallbackBase = `document-${now.toISOString().slice(0, 10)}`;
  let base = (rawFileName ?? '').trim();
  base = base.replace(/^.*[\\/]/, '');
  base = base.replace(/\.(?:html?|xhtml)$/i, '');
  base = base.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  base = base.replace(/[^a-zA-Z0-9._-]+/g, '-');
  base = base.replace(/-{2,}/g, '-');
  base = base.replace(/^[._-]+|[._-]+$/g, '');

  if (!base) {
    base = fallbackBase;
  }
  if (base.length > MAX_GENERATED_DOCUMENT_BASE_NAME_LENGTH) {
    base =
      base
        .slice(0, MAX_GENERATED_DOCUMENT_BASE_NAME_LENGTH)
        .replace(/[._-]+$/g, '') || fallbackBase;
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) {
    base = `${base}-document`;
  }
  return `${base}.html`;
}

export function buildGeneratedHtmlDocument(options: {
  bodyHtml: string;
  css: string;
  title: string;
}): string {
  const styleBlock = options.css
    ? `\n<style>\n${options.css}\n</style>`
    : '';
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(options.title)}</title>${styleBlock}
</head>
<body>
${options.bodyHtml}
</body>
</html>
`;
}

/**
 * Writes standalone HTML documents generated by the AI agent into the
 * AI-module generated-documents folder and returns a file-card payload the
 * frontend can render with a download button.
 */
@Injectable()
export class GeneratedDocumentsService {
  async generate(
    input: GenerateDocumentInput,
  ): Promise<GeneratedDocumentCard> {
    if (typeof input.html !== 'string' || input.html.trim() === '') {
      throw new AgentToolError(
        'INVALID_INPUT',
        'html is required and must contain the document body markup.',
        'Pass HTML markup built from the data already retrieved with the read-only tools.',
      );
    }
    if (input.html.length > MAX_GENERATED_DOCUMENT_HTML_LENGTH) {
      throw new AgentToolError(
        'INVALID_INPUT',
        `html is too large (maximum ${MAX_GENERATED_DOCUMENT_HTML_LENGTH} characters).`,
        'Shorten the document or split it into smaller documents.',
      );
    }

    if (input.css !== undefined && typeof input.css !== 'string') {
      throw new AgentToolError(
        'INVALID_INPUT',
        'css must be a string when provided.',
        'Pass CSS rules as text, or omit css.',
      );
    }
    const cssInput = input.css ?? '';
    if (cssInput.length > MAX_GENERATED_DOCUMENT_CSS_LENGTH) {
      throw new AgentToolError(
        'INVALID_INPUT',
        `css is too large (maximum ${MAX_GENERATED_DOCUMENT_CSS_LENGTH} characters).`,
        'Shorten the stylesheet.',
      );
    }

    const bodyHtml = sanitizeGeneratedHtml(extractHtmlBody(input.html));
    if (!bodyHtml) {
      throw new AgentToolError(
        'INVALID_INPUT',
        'The HTML body is empty after removing unsupported or unsafe markup.',
        'Provide meaningful visible HTML content (headings, paragraphs, tables, lists).',
      );
    }

    const css = sanitizeGeneratedCss(cssInput);
    const requestedName = sanitizeGeneratedFileName(input.fileName);
    const title = requestedName
      .replace(/\.html$/i, '')
      .replace(/[-_.]+/g, ' ')
      .trim();

    const documentHtml = buildGeneratedHtmlDocument({
      bodyHtml,
      css,
      title: title || 'Document',
    });

    const dir = getAiGeneratedDocumentsDir();
    await fs.mkdir(dir, { recursive: true });
    const storedName = await this.writeUniqueFile(
      dir,
      requestedName,
      documentHtml,
    );

    const urlName = encodeURIComponent(storedName);
    return {
      fileName: storedName,
      type: GENERATED_DOCUMENT_MIME_TYPE,
      url: `/uploads/${AI_GENERATED_DOCUMENTS_SUBDIR}/${urlName}`,
    };
  }

  private async writeUniqueFile(
    dir: string,
    requestedName: string,
    content: string,
  ): Promise<string> {
    const extension = path.extname(requestedName) || '.html';
    const base = requestedName.slice(0, requestedName.length - extension.length);
    const maxAttempts = 100;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const candidate =
        attempt === 0 ? requestedName : `${base}-${attempt}${extension}`;
      const target = path.join(dir, candidate);
      if (path.dirname(path.resolve(target)) !== path.resolve(dir)) {
        throw new AgentToolError(
          'INVALID_INPUT',
          'Invalid generated document file name.',
        );
      }
      try {
        await fs.writeFile(target, content, { encoding: 'utf8', flag: 'wx' });
        return candidate;
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') {
          continue;
        }
        throw error;
      }
    }

    throw new AgentToolError(
      'INTERNAL_ERROR',
      'Could not allocate a unique file name for the generated document.',
      'Try a different fileName.',
    );
  }
}
