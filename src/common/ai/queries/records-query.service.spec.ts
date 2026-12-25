import { AgentToolError } from '../tools/ai-tool.types';
import { RecordsQueryService } from './records-query.service';

function makeService() {
  const inventory = {
    searchProducts: jest.fn().mockResolvedValue({
      total: 1,
      returned: 1,
      hasMore: false,
      limit: 10,
      offset: 0,
      items: [{ id: 1, name: 'Widget' }],
    }),
    getProduct: jest.fn().mockResolvedValue({ id: 1, name: 'Widget' }),
  };
  const reference = {
    list: jest.fn().mockResolvedValue({
      entity: 'warehouses',
      total: 0,
      returned: 0,
      hasMore: false,
      limit: 10,
      offset: 0,
      items: [],
    }),
    get: jest.fn().mockResolvedValue({ id: 3, name: 'Main warehouse' }),
  };
  const operations = {
    list: jest.fn().mockResolvedValue({
      entity: 'imports',
      total: 0,
      returned: 0,
      hasMore: false,
      limit: 10,
      offset: 0,
      items: [],
    }),
    get: jest.fn().mockResolvedValue({ id: 4, documents: [] }),
  };
  const field = {
    list: jest.fn().mockResolvedValue({
      entity: 'tasks',
      total: 0,
      returned: 0,
      hasMore: false,
      limit: 10,
      offset: 0,
      items: [],
    }),
    get: jest.fn().mockResolvedValue({ id: 5, name: 'Install shelves' }),
  };

  const service = new RecordsQueryService(
    inventory as any,
    reference as any,
    operations as any,
    field as any,
  );
  return { service, inventory, reference, operations, field };
}

describe('RecordsQueryService', () => {
  it('routes product listing through inventory queries with filters and defaults', async () => {
    const { service, inventory } = makeService();
    const result = await service.list({
      entity: 'products',
      search: 'widget',
      categoryId: 7,
      subfamilyId: 8,
      familyId: 9,
      warehouseId: 2,
      supplierId: 3,
      manufacturerId: 4,
      stockStatus: 'limited',
      minStock: 1,
      maxStock: 50,
      minPrice: 2,
      maxPrice: 100,
      sortBy: 'stock',
      sortOrder: 'desc',
      limit: 10,
      offset: 20,
    });

    expect(inventory.searchProducts).toHaveBeenCalledWith({
      search: 'widget',
      categoryId: 7,
      subfamilyId: 8,
      familyId: 9,
      warehouseId: 2,
      supplierId: 3,
      manufacturerId: 4,
      stockStatus: 'limited',
      minStock: 1,
      maxStock: 50,
      minPrice: 2,
      maxPrice: 100,
      sortBy: 'stock',
      sortOrder: 'desc',
      limit: 10,
      offset: 20,
    });
    expect(result).toMatchObject({
      entity: 'products',
      total: 1,
      returned: 1,
      hasMore: false,
      items: [{ id: 1, name: 'Widget' }],
    });
  });

  it('applies default product sorting when none is provided', async () => {
    const { service, inventory } = makeService();
    await service.list({ entity: 'products', limit: 20, offset: 0 });

    expect(inventory.searchProducts).toHaveBeenCalledWith(
      expect.objectContaining({
        sortBy: 'name',
        sortOrder: 'asc',
        limit: 20,
        offset: 0,
      }),
    );
  });

  it.each([
    ['warehouses', 'reference'],
    ['stock_changes', 'reference'],
    ['imports', 'operations'],
    ['purchase_requests', 'operations'],
    ['construction_sites', 'field'],
    ['notifications', 'field'],
  ] as const)('routes list(%s) to the %s service', async (entity, target) => {
    const services = makeService();
    await services.service.list({ entity, limit: 10, offset: 0 });
    expect(services[target].list).toHaveBeenCalledWith(
      expect.objectContaining({ entity }),
    );
  });

  it('routes product detail through inventory getProduct', async () => {
    const { service, inventory } = makeService();
    await expect(service.get({ entity: 'products', id: 1 })).resolves.toEqual({
      id: 1,
      name: 'Widget',
    });
    expect(inventory.getProduct).toHaveBeenCalledWith({ productId: 1 });
  });

  it.each([
    ['families', 'reference'],
    ['returns', 'operations'],
    ['events', 'field'],
  ] as const)('routes get(%s) to the %s service', async (entity, target) => {
    const services = makeService();
    await services.service.get({ entity, id: 42 });
    expect(services[target].get).toHaveBeenCalledWith(entity, 42);
  });

  it('rejects account and agent entities even if called directly', async () => {
    const { service, inventory, reference, operations, field } = makeService();

    for (const entity of ['accounts', 'roles', 'ai_conversations'] as const) {
      await expect(
        service.list({ entity: entity as any, limit: 10, offset: 0 }),
      ).rejects.toMatchObject({
        name: 'AgentToolError',
        code: 'INVALID_INPUT',
      });
      await expect(
        service.get({ entity: entity as any, id: 1 }),
      ).rejects.toBeInstanceOf(AgentToolError);
    }

    expect(inventory.searchProducts).not.toHaveBeenCalled();
    expect(reference.list).not.toHaveBeenCalled();
    expect(operations.list).not.toHaveBeenCalled();
    expect(field.list).not.toHaveBeenCalled();
  });
});
