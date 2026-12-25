import { extractPdfText } from './pdf-text.util';

function buildPdf(contentStream: string): Buffer {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj',
    `4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj`,
  ];
  return Buffer.from(
    ['%PDF-1.4', ...objects, '%%EOF'].join('\n'),
    'latin1',
  );
}

describe('extractPdfText', () => {
  it('extracts text tokens from a simple content stream', () => {
    const pdf = buildPdf(
      'BT /F1 12 Tf 72 720 Td (Bon de livraison) Tj 0 -14 Td (Ciment 12 sacs) Tj ET',
    );

    const text = extractPdfText(pdf);
    expect(text).toContain('Bon de livraison');
    expect(text).toContain('Ciment 12 sacs');
  });

  it('extracts text from TJ arrays with kerning adjustments', () => {
    const pdf = buildPdf('BT /F1 12 Tf [(Hello) -200 (World)] TJ ET');
    expect(extractPdfText(pdf)).toContain('Hello World');
    const tightPdf = buildPdf('BT /F1 12 Tf [(Hello) -20 (World)] TJ ET');
    expect(extractPdfText(tightPdf)).toContain('HelloWorld');
  });

  it('returns an empty string for non-PDF or textless input', () => {
    expect(extractPdfText(Buffer.from('not a pdf'))).toBe('');
    expect(
      extractPdfText(buildPdf('0 0 100 100 re f')),
    ).toBe('');
  });
});
