import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGeneratedHtmlDocument,
  GeneratedDocumentsService,
  sanitizeGeneratedCss,
  sanitizeGeneratedFileName,
  sanitizeGeneratedHtml,
} from './generated-documents.service';
import { AgentToolError } from '../tools/ai-tool.types';

describe('generated document sanitization helpers', () => {
  it('strips scripts, unsafe elements, event handlers and scripting URLs', () => {
    const html = sanitizeGeneratedHtml(`
      <h1 onclick="alert('x')">Rapport</h1>
      <script>alert('x')</script>
      <style>body { color: red; }</style>
      <iframe src="https://example.com"></iframe>
      <form action="/submit"><input name="a" /></form>
      <p style="background:url(javascript:alert(1));color:#123">Texte</p>
      <a href="java\nscript:alert(1)">Lien</a>
      <img src="x" onerror="alert(1)" />
    `);

    expect(html).toContain('<h1>Rapport</h1>');
    expect(html).toContain('Texte');
    expect(html).not.toMatch(/script/i);
    expect(html).not.toMatch(/onclick|onerror/i);
    expect(html).not.toMatch(/iframe|form|input/i);
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<style');
  });

  it('sanitizes nested tags and entity-encoded scripting URLs to a fixed point', () => {
    const html = sanitizeGeneratedHtml(
      '<scr<script>ipt>alert(1)</scr</script>ipt><a href="javascript&colon;alert(2)">x</a>',
    );

    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/javascript/i);
    expect(html).not.toContain('alert(1)');
  });

  it('strips CSS imports, expressions and style-tag breakouts', () => {
    const css = sanitizeGeneratedCss(`
      @import url("https://evil.example/x.css");
      body { color: #123; }
      .x { width: expression(alert(1)); </style><script>alert(2)</script> }
    `);

    expect(css).toContain('body { color: #123; }');
    expect(css).not.toContain('@import');
    expect(css).not.toContain('expression(');
    expect(css).not.toContain('</style>');
  });

  it('normalizes file names and blocks path traversal', () => {
    expect(sanitizeGeneratedFileName('../../Rapport été 2026.html')).toBe(
      'Rapport-ete-2026.html',
    );
    expect(sanitizeGeneratedFileName('???')).toMatch(/^document-\d{4}-\d{2}-\d{2}\.html$/);
    expect(sanitizeGeneratedFileName('CON')).toBe('CON-document.html');
  });

  it('wraps body markup with sanitized CSS in a complete HTML document', () => {
    const html = buildGeneratedHtmlDocument({
      bodyHtml: '<h1>Stock</h1>',
      css: 'h1 { color: #0f766e; }',
      title: 'Rapport <Stock>',
    });

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<title>Rapport &lt;Stock&gt;</title>');
    expect(html).toContain('<style>');
    expect(html).toContain('h1 { color: #0f766e; }');
    expect(html).toContain('<h1>Stock</h1>');
  });
});

describe('GeneratedDocumentsService', () => {
  let tempRoot: string;
  let cwdSpy: jest.SpyInstance;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smartstock-ai-docs-'));
    cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(tempRoot);
  });

  afterEach(async () => {
    cwdSpy.mockRestore();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('writes a standalone HTML file into the AI generated documents folder', async () => {
    const service = new GeneratedDocumentsService();
    const result = await service.generate({
      html: '<main><h1>Rapport de stock</h1><script>alert(1)</script></main>',
      css: 'h1 { color: #0f766e; }',
      fileName: 'Rapport de stock',
    });

    expect(result).toEqual({
      fileName: 'Rapport-de-stock.html',
      type: 'text/html',
      url: '/uploads/ai-documents/generated/Rapport-de-stock.html',
    });

    const target = path.join(
      tempRoot,
      'uploads',
      'ai-documents',
      'generated',
      'Rapport-de-stock.html',
    );
    const written = await fs.readFile(target, 'utf8');
    expect(written).toContain('<!DOCTYPE html>');
    expect(written).toContain('<h1>Rapport de stock</h1>');
    expect(written).toContain('h1 { color: #0f766e; }');
    expect(written).not.toContain('alert(1)');
    expect(written).not.toContain('<script');
  });

  it('uniquifies colliding file names with a numeric suffix', async () => {
    const service = new GeneratedDocumentsService();
    const first = await service.generate({
      html: '<p>Un</p>',
      fileName: 'audit',
    });
    const second = await service.generate({
      html: '<p>Deux</p>',
      fileName: 'audit.html',
    });

    expect(first.fileName).toBe('audit.html');
    expect(second.fileName).toBe('audit-1.html');
    expect(second.url).toContain('/audit-1.html');
  });

  it('rejects empty or oversized HTML input', async () => {
    const service = new GeneratedDocumentsService();

    await expect(service.generate({ html: '   ' })).rejects.toBeInstanceOf(
      AgentToolError,
    );
    await expect(
      service.generate({ html: 'x'.repeat(200_001) }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      service.generate({ html: '<p>x</p>', css: 'x'.repeat(100_001) }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
