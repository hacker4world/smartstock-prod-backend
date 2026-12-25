import { AgentToolError } from './ai-tool.types';
import { SmartStockToolsService } from './smartstock-tools.service';

function makeService() {
  const discoveryQuery = {
    getOverview: jest.fn().mockResolvedValue({ products: 1 }),
    listReferenceData: jest.fn().mockResolvedValue({ items: [] }),
  };
  const inventoryQuery = {
    searchProducts: jest.fn().mockResolvedValue({ items: [] }),
    getProduct: jest.fn().mockResolvedValue({ id: 1 }),
    getWarehouseStock: jest.fn().mockResolvedValue({ items: [] }),
    getStockHealth: jest.fn().mockResolvedValue({ summary: {} }),
    getStockMovements: jest.fn().mockResolvedValue({ items: [] }),
  };
  const recordsQuery = {
    list: jest.fn().mockResolvedValue({
      entity: 'imports',
      total: 0,
      returned: 0,
      hasMore: false,
      limit: 20,
      offset: 0,
      items: [],
    }),
    get: jest.fn().mockResolvedValue({ id: 12 }),
  };
  const documentsQuery = {
    listDocuments: jest.fn().mockResolvedValue({ items: [] }),
    readDocument: jest.fn().mockResolvedValue({
      extraction: { format: 'html' },
      text: 'Contenu',
    }),
  };
  const generatedDocuments = {
    generate: jest.fn().mockResolvedValue({
      fileName: 'rapport.html',
      type: 'text/html',
      url: '/uploads/ai-documents/generated/rapport.html',
    }),
  };

  const service = new SmartStockToolsService(
    discoveryQuery as any,
    inventoryQuery as any,
    recordsQuery as any,
    documentsQuery as any,
    generatedDocuments as any,
  );
  return {
    service,
    discoveryQuery,
    inventoryQuery,
    recordsQuery,
    documentsQuery,
    generatedDocuments,
  };
}

describe('SmartStockToolsService extended read-only tools', () => {
  it('registers every tool with JSON schemas', () => {
    const { service } = makeService();
    const definitions = service.getDefinitions();
    const names = definitions.map((definition) => definition.name);

    expect(names).toEqual([
      'get_overview',
      'list_reference_data',
      'search_products',
      'get_product',
      'get_warehouse_stock',
      'get_stock_health',
      'get_stock_movements',
      'list_records',
      'get_record',
      'list_documents',
      'read_document',
      'generate_document',
    ]);

    for (const definition of definitions) {
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.parameters).toEqual(
        expect.objectContaining({ type: 'object' }),
      );
      expect(definition.parameters).not.toHaveProperty('$schema');
    }
  });

  it('exposes all allowed record entities and none of the excluded ones', () => {
    const { service } = makeService();
    const listRecords = service
      .getDefinitions()
      .find((definition) => definition.name === 'list_records');
    const entitySchema = (
      listRecords?.parameters.properties as Record<string, any>
    ).entity;

    expect(entitySchema.enum).toEqual(
      expect.arrayContaining([
        'products',
        'stock_changes',
        'warehouses',
        'families',
        'subfamilies',
        'categories',
        'units',
        'tva',
        'suppliers',
        'manufacturers',
        'imports',
        'exports',
        'product_requests',
        'returns',
        'purchase_requests',
        'construction_sites',
        'tasks',
        'events',
        'notifications',
      ]),
    );
    expect(entitySchema.enum).toHaveLength(19);
    for (const excluded of [
      'accounts',
      'roles',
      'permissions',
      'password_reset_requests',
      'ai_conversations',
      'ai_messages',
      'ai_skills',
      'ai_documents',
      'ai_agent_settings',
    ]) {
      expect(entitySchema.enum).not.toContain(excluded);
    }
  });

  it('validates and routes list_records with defaults and filters', async () => {
    const { service, recordsQuery } = makeService();

    const result = await service.execute('list_records', {
      entity: 'tasks',
      status: 'pending',
      constructionSiteId: 3,
      limit: 5,
      offset: 10,
    });

    expect(result).toMatchObject({ ok: true, data: { entity: 'imports' } });
    expect(recordsQuery.list).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'tasks',
        status: 'pending',
        constructionSiteId: 3,
        sortOrder: 'asc',
        limit: 5,
        offset: 10,
      }),
    );
  });

  it('routes list_records products filters and rejects unknown entities', async () => {
    const { service, recordsQuery } = makeService();

    const ok = await service.execute(
      'list_records',
      JSON.stringify({
        entity: 'products',
        stockStatus: 'limited',
        minPrice: 10,
        sortBy: 'stock_value',
        sortOrder: 'desc',
      }),
    );
    expect(ok).toMatchObject({ ok: true });
    expect(recordsQuery.list).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'products',
        stockStatus: 'limited',
        minPrice: 10,
        sortBy: 'stock_value',
        sortOrder: 'desc',
        limit: 20,
        offset: 0,
      }),
    );

    const rejected = await service.execute('list_records', {
      entity: 'accounts',
    });
    expect(rejected).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
    expect(recordsQuery.list).toHaveBeenCalledTimes(1);
  });

  it('validates and routes get_record', async () => {
    const { service, recordsQuery } = makeService();

    const ok = await service.execute('get_record', {
      entity: 'exports',
      id: 12,
    });
    expect(ok).toMatchObject({ ok: true, data: { id: 12 } });
    expect(recordsQuery.get).toHaveBeenCalledWith({
      entity: 'exports',
      id: 12,
    });

    const bad = await service.execute('get_record', { entity: 'roles', id: 1 });
    expect(bad).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
  });

  it('validates and routes list_documents and read_document', async () => {
    const { service, documentsQuery } = makeService();

    const listed = await service.execute('list_documents', {
      entity: 'purchase_requests',
      recordId: 4,
      documentType: 'demandeAchat',
    });
    expect(listed).toMatchObject({ ok: true });
    expect(documentsQuery.listDocuments).toHaveBeenCalledWith({
      entity: 'purchase_requests',
      recordId: 4,
      documentType: 'demandeAchat',
    });

    const read = await service.execute('read_document', {
      entity: 'exports',
      recordId: 7,
    });
    expect(read).toMatchObject({
      ok: true,
      data: { extraction: { format: 'html' }, text: 'Contenu' },
    });
    expect(documentsQuery.readDocument).toHaveBeenCalledWith({
      entity: 'exports',
      recordId: 7,
      documentType: undefined,
      filename: undefined,
      offset: 0,
      maxChars: 4000,
    });

    const badEntity = await service.execute('list_documents', {
      entity: 'accounts',
      recordId: 1,
    });
    expect(badEntity).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });

    const badType = await service.execute('read_document', {
      entity: 'exports',
      recordId: 1,
      documentType: 'passport',
    });
    expect(badType).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
  });

  it('validates and routes generate_document with HTML, CSS and filename', async () => {
    const { service, generatedDocuments } = makeService();

    const generated = await service.execute('generate_document', {
      html: '<h1>Rapport</h1>',
      css: 'h1 { color: #0f766e; }',
      fileName: 'rapport',
    });

    expect(generated).toMatchObject({
      ok: true,
      data: {
        fileName: 'rapport.html',
        type: 'text/html',
        url: '/uploads/ai-documents/generated/rapport.html',
      },
    });
    expect(generatedDocuments.generate).toHaveBeenCalledWith({
      html: '<h1>Rapport</h1>',
      css: 'h1 { color: #0f766e; }',
      fileName: 'rapport',
    });

    const invalid = await service.execute('generate_document', { html: '' });
    expect(invalid).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
    expect(generatedDocuments.generate).toHaveBeenCalledTimes(1);
  });

  it('serializes AgentToolError failures and hides internal errors', async () => {
    const { service, recordsQuery, documentsQuery } = makeService();
    recordsQuery.get.mockRejectedValueOnce(
      new AgentToolError('NOT_FOUND', 'Missing record.', 'List ids first.'),
    );

    const handled = await service.execute('get_record', {
      entity: 'returns',
      id: 99,
    });
    expect(handled).toEqual({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Missing record.',
        hint: 'List ids first.',
      },
    });

    documentsQuery.readDocument.mockRejectedValueOnce(
      new Error('EACCES: raw filesystem path'),
    );
    const unexpected = await service.execute('read_document', {
      entity: 'imports',
      recordId: 1,
    });
    expect(unexpected).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Tool "read_document" failed while retrieving data.',
      },
    });
  });
});
