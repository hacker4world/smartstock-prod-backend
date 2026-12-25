import { htmlToText } from './html-text.util';

describe('htmlToText', () => {
  it('extracts readable table rows and strips styles, scripts and markup', () => {
    const html = `<!DOCTYPE html>
      <html>
        <head>
          <title>Bon de livraison</title>
          <style>.hidden { display: none; }</style>
        </head>
        <body>
          <!-- internal comment -->
          <h1>Bon de livraison N&deg; 42</h1>
          <table>
            <thead>
              <tr><th>Produit</th><th>Quantit&eacute;</th></tr>
            </thead>
            <tbody>
              <tr><td>Ciment &amp; sable</td><td>12</td></tr>
              <tr><td>Vis</td><td>100</td></tr>
            </tbody>
          </table>
          <p>Total&nbsp;: 112 unit&eacute;s &#8212; merci</p>
          <script>alert('x')</script>
        </body>
      </html>`;

    const text = htmlToText(html);

    expect(text).toContain('Bon de livraison N° 42');
    expect(text).toContain('Produit | Quantité');
    expect(text).toContain('Ciment & sable | 12');
    expect(text).toContain('Vis | 100');
    expect(text).toContain('Total : 112 unités — merci');
    expect(text).not.toContain('display: none');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('<');
  });

  it('handles lists, line breaks and empty input', () => {
    expect(htmlToText('')).toBe('');
    expect(htmlToText('<ul><li>Premier</li><li>Deuxième</li></ul>')).toBe(
      '- Premier\n- Deuxième',
    );
    expect(htmlToText('Ligne 1<br/>Ligne 2')).toBe('Ligne 1\nLigne 2');
  });
});
