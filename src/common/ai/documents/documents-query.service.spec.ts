import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ExportType } from '../../../import-export-module/entities/export.entity';
import { AgentToolError } from '../tools/ai-tool.types';
import { DocumentsQueryService } from './documents-query.service';

function fakeDataSource(records: Record<string, unknown>) {
  return {
    getRepository: jest.fn((entity: { name: string }) => ({
      findOne: jest.fn(async () => records[entity.name] ?? null),
    })),
  };
}

function minimalPdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj',
      '<< /Type /Catalog /Pages 2 0 R >>',
      'endobj',
      '2 0 obj',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      'endobj',
      '3 0 obj',
      '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
      'endobj',
      '4 0 obj',
      `<< /Length ${stream.length} >>`,
      'stream',
      stream,
      'endstream',
      'endobj',
      '%%EOF',
    ].join('\n'),
    'latin1',
  );
}

async function writeFile(file: string, content: string | Buffer) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

describe('DocumentsQueryService', () => {
  let tempRoot: string;
  let uploads: string;
  let cwdSpy: jest.SpyInstance;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smartstock-docs-'));
    uploads = path.join(tempRoot, 'uploads');
    await fs.mkdir(uploads, { recursive: true });
    cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(tempRoot);
  });

  afterEach(async () => {
    cwdSpy.mockRestore();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('lists and reads import attachment fields, reporting missing files', async () => {
    const pdfName = 'commande.pdf';
    await writeFile(path.join(uploads, pdfName), minimalPdf('Hello SmartStock'));
    const dataSource = fakeDataSource({
      Import: {
        id: 10,
        bonDeCommande: pdfName,
        bonDeLivraison: 'missing.pdf',
      },
    });
    const service = new DocumentsQueryService(dataSource as any);

    const listed = await service.listDocuments({
      entity: 'imports',
      recordId: 10,
    });

    expect(listed.total).toBe(2);
    expect(listed.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'bonDeCommande',
          field: 'bonDeCommande',
          filename: pdfName,
          exists: true,
          readable: true,
          format: 'pdf',
          relativePath: pdfName,
          url: `/uploads/${pdfName}`,
        }),
        expect.objectContaining({
          type: 'bonDeLivraison',
          field: 'bonDeLivraison',
          filename: 'missing.pdf',
          exists: false,
          readable: false,
          note: expect.stringContaining('not found'),
        }),
      ]),
    );

    const read = await service.readDocument({
      entity: 'imports',
      recordId: 10,
      documentType: 'bonDeCommande',
      offset: 0,
      maxChars: 2000,
    });

    expect(read.document.filename).toBe(pdfName);
    expect(read.extraction).toMatchObject({
      format: 'pdf',
      method: 'pdf_best_effort',
      truncated: false,
    });
    expect(read.text).toContain('Hello SmartStock');
  });

  it('reads generated HTML documents with pagination and selection metadata', async () => {
    const exportDoc = 'fiche.html';
    const html =
      '<html><head><style>.x{color:red}</style></head><body>' +
      '<table><tr><th>Produit</th><th>Quantité</th></tr>' +
      '<tr><td>Vis &amp; boulons</td><td>12</td></tr></table>' +
      '<script>alert(1)</script></body></html>';
    await writeFile(
      path.join(uploads, 'sorties', '7', exportDoc),
      html,
    );
    await writeFile(
      path.join(uploads, 'sorties', '7', 'archive.html'),
      '<p>Ancienne version</p>',
    );
    const dataSource = fakeDataSource({
      Export: {
        id: 7,
        exportType: ExportType.EXTERNAL,
        ficheExpedition: exportDoc,
      },
    });
    const service = new DocumentsQueryService(dataSource as any);

    const listed = await service.listDocuments({
      entity: 'exports',
      recordId: 7,
    });
    expect(listed.items).toHaveLength(2);
    expect(listed.items[0]).toMatchObject({
      filename: exportDoc,
      field: 'ficheExpedition',
      type: 'bonDeLivraison',
      exists: true,
      readable: true,
      format: 'html',
      relativePath: `sorties/7/${exportDoc}`,
      url: `/uploads/sorties/7/${exportDoc}`,
    });
    expect(
      listed.items.find((entry: any) => entry.filename === 'archive.html'),
    ).toMatchObject({ field: null, type: 'attachment' });

    // Without a selector the primary field document wins over scanned files.
    const firstPage = await service.readDocument({
      entity: 'exports',
      recordId: 7,
      offset: 0,
      maxChars: 20,
    });
    expect(firstPage.document.filename).toBe(exportDoc);
    expect(firstPage.extraction).toMatchObject({
      format: 'html',
      method: 'html_to_text',
      offset: 0,
      returnedChars: 20,
      truncated: true,
      nextOffset: 20,
    });
    expect(firstPage.note).toContain('offset 20');

    const secondPage = await service.readDocument({
      entity: 'exports',
      recordId: 7,
      filename: exportDoc,
      offset: 20,
      maxChars: 2000,
    });
    const combined = firstPage.text + secondPage.text;
    expect(combined).toContain('Produit | Quantité');
    expect(combined).toContain('Vis & boulons | 12');
    expect(combined).not.toContain('alert(1)');
    expect(combined).not.toContain('color:red');
  });

  it('scans generated folders, infers document types and detects ambiguous selections', async () => {
    await writeFile(
      path.join(uploads, 'demandes', '5', 'fiche_expedition_123.html'),
      '<p>Demande expédiée</p>',
    );
    await writeFile(
      path.join(uploads, 'demandes', '5', 'bon_de_livraison_123.html'),
      '<p>Livraison</p>',
    );
    const dataSource = fakeDataSource({
      ProductRequest: { id: 5, ficheExpedition: null },
    });
    const service = new DocumentsQueryService(dataSource as any);

    const listed = await service.listDocuments({
      entity: 'product_requests',
      recordId: 5,
    });
    expect(listed.items.map((entry: any) => entry.type).sort()).toEqual([
      'bonDeLivraison',
      'ficheExpedition',
    ]);

    await expect(
      service.readDocument({
        entity: 'product_requests',
        recordId: 5,
        offset: 0,
        maxChars: 2000,
      }),
    ).rejects.toMatchObject({
      name: 'AgentToolError',
      code: 'AMBIGUOUS_DOCUMENT',
    });

    const selected = await service.readDocument({
      entity: 'product_requests',
      recordId: 5,
      documentType: 'ficheExpedition',
      offset: 0,
      maxChars: 2000,
    });
    expect(selected.document.filename).toBe('fiche_expedition_123.html');
    expect(selected.text).toContain('Demande expédiée');

    const filtered = await service.listDocuments({
      entity: 'product_requests',
      recordId: 5,
      documentType: 'bonDeLivraison',
    });
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0].filename).toBe('bon_de_livraison_123.html');
  });

  it('supports return and purchase request generated documents', async () => {
    await writeFile(
      path.join(uploads, 'retours', '3', 'bon_de_retour_3.html'),
      '<p>Retour accepté</p>',
    );
    await writeFile(
      path.join(uploads, 'achats', '4', 'demande_achat_4.html'),
      '<p>Achat urgent</p>',
    );
    const dataSource = fakeDataSource({
      Return: { id: 3, bonRetour: 'bon_de_retour_3.html' },
      PurchaseRequest: { id: 4, demandeAchat: null },
    });
    const service = new DocumentsQueryService(dataSource as any);

    const returned = await service.readDocument({
      entity: 'returns',
      recordId: 3,
      offset: 0,
      maxChars: 2000,
    });
    expect(returned.document.type).toBe('bonRetour');
    expect(returned.text).toContain('Retour accepté');

    const purchase = await service.readDocument({
      entity: 'purchase_requests',
      recordId: 4,
      offset: 0,
      maxChars: 2000,
    });
    expect(purchase.document.type).toBe('demandeAchat');
    expect(purchase.text).toContain('Achat urgent');
  });

  it('never reads files outside the uploads root or follows symlinks', async () => {
    const secret = path.join(tempRoot, 'secret.txt');
    await writeFile(secret, 'TOP-SECRET-ACCOUNT-DATA');
    await writeFile(
      path.join(uploads, 'sorties', '9', 'safe.html'),
      '<p>Public doc</p>',
    );
    try {
      await fs.symlink(
        secret,
        path.join(uploads, 'sorties', '9', 'linked.html'),
      );
    } catch {
      // Creating symlinks may require privileges on Windows; the traversal
      // and regular-file checks below are still verified without it.
    }
    const dataSource = fakeDataSource({
      Export: {
        id: 9,
        exportType: ExportType.TO_WAREHOUSE,
        ficheExpedition: '../secret.txt',
      },
    });
    const service = new DocumentsQueryService(dataSource as any);

    const listed = await service.listDocuments({
      entity: 'exports',
      recordId: 9,
    });

    expect(listed.items.map((entry: any) => entry.filename)).toEqual(
      expect.arrayContaining(['secret.txt', 'safe.html']),
    );
    expect(listed.items).toHaveLength(2);
    expect(
      listed.items.find((entry: any) => entry.filename === 'linked.html'),
    ).toBeUndefined();
    expect(
      listed.items.find((entry: any) => entry.filename === 'safe.html'),
    ).toMatchObject({ exists: true, readable: true });
    expect(
      listed.items.find((entry: any) => entry.filename === 'secret.txt'),
    ).toMatchObject({ exists: false });

    await expect(
      service.readDocument({
        entity: 'exports',
        recordId: 9,
        filename: '../secret.txt',
        offset: 0,
        maxChars: 2000,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const safe = await service.readDocument({
      entity: 'exports',
      recordId: 9,
      filename: 'safe.html',
      offset: 0,
      maxChars: 2000,
    });
    expect(safe.text).toBe('Public doc');
    expect(safe.text).not.toContain('TOP-SECRET');
  });

  it('rejects unsupported document formats and reports missing records', async () => {
    await writeFile(
      path.join(uploads, 'sorties', '11', 'data.bin'),
      Buffer.from([0, 1, 2, 3]),
    );
    const dataSource = fakeDataSource({
      Export: {
        id: 11,
        exportType: ExportType.TO_WAREHOUSE,
        ficheExpedition: 'data.bin',
      },
      Import: null,
    });
    const service = new DocumentsQueryService(dataSource as any);

    const listed = await service.listDocuments({
      entity: 'exports',
      recordId: 11,
    });
    expect(listed.items[0]).toMatchObject({
      exists: true,
      readable: false,
      format: null,
    });

    await expect(
      service.readDocument({
        entity: 'exports',
        recordId: 11,
        offset: 0,
        maxChars: 2000,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_DOCUMENT' });

    await expect(
      service.listDocuments({ entity: 'imports', recordId: 999 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('validates pagination inputs', async () => {
    const dataSource = fakeDataSource({
      Import: { id: 1, bonDeCommande: 'a.pdf', bonDeLivraison: 'b.pdf' },
    });
    const service = new DocumentsQueryService(dataSource as any);

    for (const input of [
      { offset: -1, maxChars: 1000 },
      { offset: 0, maxChars: 0 },
    ]) {
      await expect(
        service.readDocument({
          entity: 'imports',
          recordId: 1,
          ...input,
        }),
      ).rejects.toBeInstanceOf(AgentToolError);
    }
  });
});
