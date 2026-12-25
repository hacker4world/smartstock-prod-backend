import { inflateRawSync, inflateSync } from 'node:zlib';

interface PdfObject {
  id: number;
  generation: number;
  dict: string;
  /** Decoded stream bytes, or null when the object has no decodable stream. */
  stream: Buffer | null;
}

interface TextToken {
  kind: 'string' | 'number' | 'name' | 'array' | 'operator';
  bytes?: number[];
  hex?: boolean;
  number?: number;
  name?: string;
  items?: TextToken[];
  operator?: string;
}

const CP1252_EXTRA: Record<number, string> = {
  0x80: '€',
  0x82: '‚',
  0x83: 'ƒ',
  0x84: '„',
  0x85: '…',
  0x86: '†',
  0x87: '‡',
  0x88: 'ˆ',
  0x89: '‰',
  0x8a: 'Š',
  0x8b: '‹',
  0x8c: 'Œ',
  0x8e: 'Ž',
  0x91: '‘',
  0x92: '’',
  0x93: '“',
  0x94: '”',
  0x95: '•',
  0x96: '–',
  0x97: '—',
  0x98: '˜',
  0x99: '™',
  0x9a: 'š',
  0x9b: '›',
  0x9c: 'œ',
  0x9e: 'ž',
  0x9f: 'Ÿ',
};

function decodeSingleByte(code: number): string {
  if (code === 0x0d) return '\n';
  if (code === 0x0a) return '\n';
  if (code === 0x09) return ' ';
  if (code >= 0x20 && code <= 0x7e) return String.fromCharCode(code);
  if (CP1252_EXTRA[code]) return CP1252_EXTRA[code];
  if (code >= 0xa0 && code <= 0xff) return String.fromCharCode(code);
  return '';
}

function hexToBytes(hex: string): number[] {
  let clean = hex.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 0) return [];
  if (clean.length % 2 === 1) clean += '0';
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    bytes.push(Number.parseInt(clean.slice(i, i + 2), 16));
  }
  return bytes;
}

function hexToUnicode(hex: string): string {
  const bytes = hexToBytes(hex);
  if (bytes.length === 0) return '';
  let out = '';
  if (bytes.length % 2 === 0) {
    for (let i = 0; i < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

function parsePdfObjects(buffer: Buffer): PdfObject[] {
  const text = buffer.toString('latin1');
  const objects: PdfObject[] = [];
  const objectRe = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;

  while ((match = objectRe.exec(text))) {
    const id = Number(match[1]);
    const generation = Number(match[2]);
    const bodyStart = match.index + match[0].length;
    const endObjIndex = text.indexOf('endobj', bodyStart);
    const searchEnd = endObjIndex === -1 ? text.length : endObjIndex;
    const streamIndex = text.indexOf('stream', bodyStart);

    if (streamIndex !== -1 && streamIndex < searchEnd) {
      const dict = text.slice(bodyStart, streamIndex);
      let dataStart = streamIndex + 'stream'.length;
      if (text[dataStart] === '\r') dataStart += 1;
      if (text[dataStart] === '\n') dataStart += 1;

      let endStreamIndex = text.indexOf('endstream', dataStart);
      if (endStreamIndex === -1) endStreamIndex = searchEnd;

      let dataEnd = endStreamIndex;
      while (dataEnd > dataStart) {
        const last = buffer[dataEnd - 1];
        if (last === 0x0a || last === 0x0d) dataEnd -= 1;
        else break;
      }

      const raw = buffer.subarray(dataStart, dataEnd);
      const stream = decodeStream(dict, raw);

      const afterStream = text.indexOf('endstream', endStreamIndex);
      const nextEndObj =
        afterStream === -1 ? endObjIndex : text.indexOf('endobj', afterStream);
      const nextIndex =
        nextEndObj === -1 ? text.length : nextEndObj + 'endobj'.length;

      objects.push({ id, generation, dict, stream });
      objectRe.lastIndex = nextIndex;
    } else {
      const dict = text.slice(bodyStart, searchEnd);
      objects.push({ id, generation, dict, stream: null });
      objectRe.lastIndex =
        endObjIndex === -1 ? text.length : endObjIndex + 'endobj'.length;
    }
  }

  return objects;
}

function decodeStream(dict: string, raw: Buffer): Buffer | null {
  const filterMatch = dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/);
  const filters = filterMatch ? filterMatch[1] : '';
  if (!filters) return raw;

  if (/FlateDecode|\/Fl\b/.test(filters)) {
    try {
      return inflateSync(raw);
    } catch {
      // Fall through to raw deflate.
    }
    try {
      return inflateRawSync(raw);
    } catch {
      return null;
    }
  }

  // Unsupported stream filter (DCTDecode/images, LZW, ASCII85...). Returning
  // the raw bytes is still useful for plain-text streams.
  return raw;
}

function parseToUnicodeMap(content: string): Map<number, string> {
  const map = new Map<number, string>();
  let block: RegExpExecArray | null;

  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((block = bfcharRe.exec(content))) {
    const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let pair: RegExpExecArray | null;
    while ((pair = pairRe.exec(block[1]))) {
      const source = Number.parseInt(pair[1], 16);
      const destination = hexToUnicode(pair[2]);
      if (Number.isFinite(source) && destination) {
        map.set(source, destination);
      }
    }
  }

  const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((block = bfrangeRe.exec(content))) {
    const rangeRe =
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g;
    let range: RegExpExecArray | null;
    while ((range = rangeRe.exec(block[1]))) {
      const start = Number.parseInt(range[1], 16);
      const end = Number.parseInt(range[2], 16);
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end < start ||
        end - start > 65535
      ) {
        continue;
      }

      if (range[3]) {
        const baseHex = range[3];
        const codePointUnits = Math.max(1, Math.floor(baseHex.length / 4));
        const suffixHex = baseHex.slice(-4);
        const prefixHex =
          codePointUnits > 1 ? baseHex.slice(0, baseHex.length - 4) : '';
        const baseSuffix = Number.parseInt(suffixHex || '0', 16);
        for (let code = start; code <= end; code += 1) {
          const next = (baseSuffix + (code - start))
            .toString(16)
            .padStart(4, '0')
            .slice(-4);
          const mapped = hexToUnicode(prefixHex + next);
          if (mapped) map.set(code, mapped);
        }
      } else if (range[4]) {
        const destinations = Array.from(
          range[4].matchAll(/<([0-9A-Fa-f]+)>/g),
        ).map((entry) => hexToUnicode(entry[1]));
        for (
          let i = 0;
          i < destinations.length && start + i <= end;
          i += 1
        ) {
          if (destinations[i]) map.set(start + i, destinations[i]);
        }
      }
    }
  }

  return map;
}

function decodeTextBytes(
  bytes: number[],
  fontMap: Map<number, string> | null,
): string {
  if (bytes.length === 0) return '';

  if (fontMap && fontMap.size > 0) {
    let maxKey = 0;
    for (const key of fontMap.keys()) {
      if (key > maxKey) maxKey = key;
    }

    if (maxKey > 0xff) {
      // Composite font: codes are usually 2 bytes.
      if (bytes.length >= 2) {
        let out = '';
        for (let i = 0; i + 1 < bytes.length; i += 2) {
          const code = (bytes[i] << 8) | bytes[i + 1];
          const mapped = fontMap.get(code);
          out += mapped ?? '';
        }
        if (out) return out;
      }
    }

    let out = '';
    let mappedAny = false;
    for (const byte of bytes) {
      const mapped = fontMap.get(byte);
      if (mapped !== undefined) {
        out += mapped;
        mappedAny = true;
      } else {
        out += decodeSingleByte(byte);
      }
    }
    if (mappedAny) return out;
  }

  return bytes.map((byte) => decodeSingleByte(byte)).join('');
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\0';
}

function isDelimiter(ch: string): boolean {
  return '()<>[]{}/%'.includes(ch);
}

function readLiteralString(
  content: string,
  startIndex: number,
): { bytes: number[]; nextIndex: number } {
  const bytes: number[] = [];
  let depth = 1;
  let i = startIndex;

  while (i < content.length && depth > 0) {
    const ch = content[i];
    if (ch === '\\') {
      i += 1;
      if (i >= content.length) break;
      const esc = content[i];
      if (esc === 'n') {
        bytes.push(0x0a);
        i += 1;
      } else if (esc === 'r') {
        bytes.push(0x0d);
        i += 1;
      } else if (esc === 't') {
        bytes.push(0x09);
        i += 1;
      } else if (esc === 'b') {
        bytes.push(0x08);
        i += 1;
      } else if (esc === 'f') {
        bytes.push(0x0c);
        i += 1;
      } else if (esc === '(' || esc === ')' || esc === '\\') {
        bytes.push(esc.charCodeAt(0));
        i += 1;
      } else if (esc === '\r') {
        i += 1;
        if (content[i] === '\n') i += 1;
      } else if (esc === '\n') {
        i += 1;
      } else if (/[0-7]/.test(esc)) {
        let octal = esc;
        i += 1;
        while (octal.length < 3 && /[0-7]/.test(content[i] ?? '')) {
          octal += content[i];
          i += 1;
        }
        bytes.push(Number.parseInt(octal, 8) & 0xff);
      } else {
        bytes.push(esc.charCodeAt(0));
        i += 1;
      }
    } else if (ch === '(') {
      depth += 1;
      bytes.push(0x28);
      i += 1;
    } else if (ch === ')') {
      depth -= 1;
      i += 1;
      if (depth > 0) bytes.push(0x29);
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
      i += 1;
    }
  }

  return { bytes, nextIndex: i };
}

function tokenizeContent(content: string): TextToken[] {
  const tokens: TextToken[] = [];
  const arrayStack: TextToken[][] = [];
  let i = 0;

  const pushToken = (token: TextToken) => {
    if (arrayStack.length > 0) {
      arrayStack[arrayStack.length - 1].push(token);
    } else {
      tokens.push(token);
    }
  };

  while (i < content.length) {
    const ch = content[i];

    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }

    if (ch === '%') {
      while (i < content.length && content[i] !== '\n' && content[i] !== '\r') {
        i += 1;
      }
      continue;
    }

    if (ch === '(') {
      const { bytes, nextIndex } = readLiteralString(content, i + 1);
      pushToken({ kind: 'string', bytes, hex: false });
      i = nextIndex;
      continue;
    }

    if (ch === '<') {
      if (content[i + 1] === '<') {
        // Inline dictionary; skip it so its keys are not treated as operators.
        let depth = 1;
        i += 2;
        while (i < content.length && depth > 0) {
          if (content[i] === '<' && content[i + 1] === '<') {
            depth += 1;
            i += 2;
          } else if (content[i] === '>' && content[i + 1] === '>') {
            depth -= 1;
            i += 2;
          } else {
            i += 1;
          }
        }
        continue;
      }
      const end = content.indexOf('>', i + 1);
      if (end === -1) break;
      const hex = content.slice(i + 1, end);
      pushToken({ kind: 'string', bytes: hexToBytes(hex), hex: true });
      i = end + 1;
      continue;
    }

    if (ch === '>' && content[i + 1] === '>') {
      i += 2;
      continue;
    }

    if (ch === '[') {
      arrayStack.push([]);
      i += 1;
      continue;
    }

    if (ch === ']') {
      const items = arrayStack.pop() ?? [];
      pushToken({ kind: 'array', items });
      i += 1;
      continue;
    }

    if (ch === '/') {
      let j = i + 1;
      while (j < content.length && !isWhitespace(content[j]) && !isDelimiter(content[j])) {
        j += 1;
      }
      pushToken({ kind: 'name', name: content.slice(i + 1, j) });
      i = j;
      continue;
    }

    if (ch === '{' || ch === '}' || ch === ')' || ch === '>') {
      i += 1;
      continue;
    }

    const numberMatch = /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(content.slice(i, i + 32));
    if (numberMatch) {
      pushToken({ kind: 'number', number: Number(numberMatch[0]) });
      i += numberMatch[0].length;
      continue;
    }

    let j = i;
    while (j < content.length && !isWhitespace(content[j]) && !isDelimiter(content[j])) {
      j += 1;
    }
    if (j === i) {
      i += 1;
      continue;
    }
    const word = content.slice(i, j);
    i = j;
    if (word === 'true' || word === 'false' || word === 'null') continue;
    pushToken({ kind: 'operator', operator: word });
  }

  return tokens;
}

function extractFromContentStream(
  content: string,
  resolveFont: (resourceName: string) => Map<number, string> | null,
  fallbackMap: Map<number, string>,
): string {
  const tokens = tokenizeContent(content);
  const operands: TextToken[] = [];
  let currentFontMap: Map<number, string> | null = null;
  let out = '';

  const appendNewline = () => {
    if (out.length > 0 && !out.endsWith('\n')) out += '\n';
  };
  const showString = (token: TextToken | undefined) => {
    if (!token || token.kind !== 'string' || !token.bytes) return;
    out += decodeTextBytes(token.bytes, currentFontMap ?? fallbackMap);
  };

  for (const token of tokens) {
    if (token.kind !== 'operator') {
      operands.push(token);
      continue;
    }

    const op = token.operator;
    switch (op) {
      case 'Tf': {
        const nameToken = operands.length >= 2 ? operands[operands.length - 2] : null;
        currentFontMap =
          nameToken && nameToken.kind === 'name' && nameToken.name
            ? resolveFont(nameToken.name)
            : null;
        break;
      }
      case 'Tj': {
        showString(operands[operands.length - 1]);
        break;
      }
      case 'TJ': {
        const arr = operands[operands.length - 1];
        if (arr && arr.kind === 'array' && arr.items) {
          for (const item of arr.items) {
            if (item.kind === 'string') {
              showString(item);
            } else if (
              item.kind === 'number' &&
              typeof item.number === 'number' &&
              item.number < -120
            ) {
              out += ' ';
            }
          }
        }
        break;
      }
      case "'": {
        appendNewline();
        showString(operands[operands.length - 1]);
        break;
      }
      case '"': {
        appendNewline();
        showString(operands[operands.length - 1]);
        break;
      }
      case 'Td':
      case 'TD': {
        const ty = operands[operands.length - 1];
        if (ty && ty.kind === 'number' && Math.abs(ty.number ?? 0) > 1) {
          appendNewline();
        }
        break;
      }
      case 'T*':
      case 'Tm':
      case 'ET': {
        appendNewline();
        break;
      }
      default:
        break;
    }

    operands.length = 0;
  }

  return out;
}

function normalizeExtractedText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
    .filter((line, index, lines) => line.length > 0 || (index > 0 && lines[index - 1]?.length > 0))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Best-effort text extraction from a PDF buffer.
 *
 * Supports uncompressed and FlateDecode content streams with literal and
 * hexadecimal strings, TJ arrays, Tf font switching and ToUnicode CMaps
 * (including Identity-H / 2-byte encodings). Scanned/image-only PDFs or
 * documents using unusual encodings will yield an empty string; callers
 * should report that the text could not be extracted.
 */
export function extractPdfText(buffer: Buffer): string {
  if (!buffer || buffer.length === 0) return '';
  const objects = parsePdfObjects(buffer);
  if (objects.length === 0) return '';

  const objectsById = new Map<number, PdfObject>();
  for (const object of objects) objectsById.set(object.id, object);

  const globalMap = new Map<number, string>();
  const cmapByObjectId = new Map<number, Map<number, string>>();

  for (const object of objects) {
    if (!object.stream) continue;
    const content = object.stream.toString('latin1');
    if (content.includes('beginbfchar') || content.includes('beginbfrange')) {
      const map = parseToUnicodeMap(content);
      if (map.size > 0) {
        cmapByObjectId.set(object.id, map);
        for (const [code, value] of map.entries()) {
          if (!globalMap.has(code)) globalMap.set(code, value);
        }
      }
    }
  }

  // Build font object id -> CMap (from the font dictionary's /ToUnicode ref).
  const fontMapByObjectId = new Map<number, Map<number, string>>();
  for (const object of objects) {
    if (!/\/Type\s*\/Font\b/.test(object.dict)) continue;
    const toUnicodeRef = object.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    if (!toUnicodeRef) continue;
    const cmap = cmapByObjectId.get(Number(toUnicodeRef[1]));
    if (cmap) fontMapByObjectId.set(object.id, cmap);
  }

  // Map resource names (e.g. /F1) to font object ids using /Font resource
  // dictionaries found anywhere in the document.
  const resourceFonts = new Map<string, Map<number, string>>();
  const collectFontResources = (dict: string) => {
    const fontDictRe = /\/Font\s*<<([\s\S]*?)>>/g;
    let block: RegExpExecArray | null;
    while ((block = fontDictRe.exec(dict))) {
      const entryRe = /\/([A-Za-z0-9_+.\-]+)\s+(\d+)\s+\d+\s+R/g;
      let entry: RegExpExecArray | null;
      while ((entry = entryRe.exec(block[1]))) {
        const fontObj = objectsById.get(Number(entry[2]));
        if (!fontObj) continue;
        const cmap
          = fontMapByObjectId.get(fontObj.id) ??
            (() => {
              const ref = fontObj.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
              return ref ? cmapByObjectId.get(Number(ref[1])) ?? null : null;
            })();
        if (cmap) resourceFonts.set(entry[1], cmap);
      }
    }
  };
  for (const object of objects) collectFontResources(object.dict);

  const resolveFont = (resourceName: string): Map<number, string> | null =>
    resourceFonts.get(resourceName) ?? null;

  const chunks: string[] = [];
  for (const object of objects) {
    if (!object.stream) continue;
    const dict = object.dict;
    if (
      /\/Subtype\s*\/Image\b/.test(dict) ||
      /\/Type\s*\/(Metadata|XRef|ObjStm)\b/.test(dict) ||
      /\/FontFile2?\b|\/FontFile3\b/.test(dict) ||
      /\/Length1\b/.test(dict)
    ) {
      continue;
    }

    const content = object.stream.toString('latin1');
    if (
      content.includes('beginbfchar') ||
      content.includes('beginbfrange') ||
      content.includes('begincmap')
    ) {
      continue;
    }
    if (
      !/\b(?:BT|ET|Tj|TJ|Tf)\b/.test(content) &&
      !content.includes('Tj') &&
      !content.includes('TJ')
    ) {
      continue;
    }

    const extracted = extractFromContentStream(content, resolveFont, globalMap);
    if (extracted.trim()) chunks.push(extracted);
  }

  return normalizeExtractedText(chunks.join('\n'));
}
