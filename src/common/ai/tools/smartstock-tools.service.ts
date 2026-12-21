import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { AiToolDefinition } from '../ai.types';
import { DiscoveryQueryService } from '../queries/discovery-query.service';
import { InventoryQueryService } from '../queries/inventory-query.service';
import { AgentToolDefinition, AgentToolError } from './ai-tool.types';
import type { AgentToolContext } from './ai-tool.types';

const stockStatusSchema = z.enum([
  'out_of_stock',
  'limited',
  'negative',
  'healthy',
]);

const sortOrderSchema = z.enum(['asc', 'desc']);

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a date in YYYY-MM-DD format.');

function toToolJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, { io: 'input' }) as Record<
    string,
    unknown
  >;
  delete jsonSchema.$schema;
  return jsonSchema;
}

function describeZodIssues(error: z.ZodError): Array<{
  path: string;
  message: string;
}> {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || '(root)',
    message: issue.message,
  }));
}

@Injectable()
export class SmartStockToolsService {
  private readonly logger = new Logger(SmartStockToolsService.name);
  private readonly tools = new Map<string, AgentToolDefinition>();

  constructor(
    private readonly discoveryQuery: DiscoveryQueryService,
    private readonly inventoryQuery: InventoryQueryService,
  ) {
    this.register({
      name: 'get_overview',
      description:
        'Get a read-only snapshot of the whole SmartStock workspace. Returns inventory totals (product count, stock quantity, estimated stock value at average cost, out-of-stock/low-stock/negative-stock counts), warehouse count, pending document counts and values (imports, exports, product requests, returns, purchase requests), construction site and task status summaries including overdue tasks, upcoming calendar events, latest notifications, and the top low-stock products. Use this first for broad questions such as "how is the stock situation", "what needs attention", or a general dashboard summary. For details about specific products, warehouses, or stock health lists, follow up with search_products, get_stock_health, get_product, or get_warehouse_stock.',
      schema: z.object({}),
      readOnly: true,
      execute: () => this.discoveryQuery.getOverview(),
    });

    this.register({
      name: 'list_reference_data',
      description:
        'List and search SmartStock reference data to resolve names to numeric IDs. Choose the resource and optionally a partial, case-insensitive search string. Resources: warehouses (id, name, address, locationType, lat, long); families, subfamilies (with parent family), categories (with parent subfamily and family); units; tva (tax rate amount); suppliers (id, name, contact, address); manufacturers (id, name, contact, address); construction_sites (id, name, address, status). Use this before any tool that expects a warehouseId, categoryId, familyId, supplierId, manufacturerId, etc. Returns total count, returned count, truncated flag, and items.',
      schema: z.object({
        resource: z.enum([
          'warehouses',
          'families',
          'subfamilies',
          'categories',
          'units',
          'tva',
          'suppliers',
          'manufacturers',
          'construction_sites',
        ]),
        search: z.string().trim().min(1).max(100).optional(),
        limit: z.number().int().min(1).max(100).default(50),
      }),
      readOnly: true,
      execute: (input) =>
        this.discoveryQuery.listReferenceData({
          resource: input.resource as Parameters<
            DiscoveryQueryService['listReferenceData']
          >[0]['resource'],
          search: input.search as string | undefined,
          limit: input.limit as number,
        }),
    });

    this.register({
      name: 'search_products',
      description:
        'Search products with compact rows for listing, filtering, ranking, and comparisons. Filters: partial product name search; categoryId, subfamilyId, familyId (resolve via list_reference_data); warehouseId (restricts to products linked to that warehouse and adds warehouseStock for that warehouse); supplierId and manufacturerId; stockStatus one of out_of_stock (stock = 0), limited (stock < minimumStock, including negative), negative (stock < 0), healthy (stock > 0 and stock >= minimumStock); minStock/maxStock on total stock; minPrice/maxPrice on averagePrice. Returns id, name, categoryPath, unit, stock (total across all warehouses unless warehouseId is set, in which case stock remains the total and warehouseStock is the quantity in that warehouse), minimumStock, stockStatus, averagePrice, stockValue (stock * averagePrice), createdAt. Use sortBy and sortOrder to rank, and limit/offset for pagination. Always check the note and total/returned/hasMore fields to know whether results are partial.',
      schema: z.object({
        search: z.string().trim().min(1).max(100).optional(),
        categoryId: z.number().int().positive().optional(),
        subfamilyId: z.number().int().positive().optional(),
        familyId: z.number().int().positive().optional(),
        warehouseId: z.number().int().positive().optional(),
        supplierId: z.number().int().positive().optional(),
        manufacturerId: z.number().int().positive().optional(),
        stockStatus: stockStatusSchema.optional(),
        minStock: z.number().min(0).optional(),
        maxStock: z.number().min(0).optional(),
        minPrice: z.number().min(0).optional(),
        maxPrice: z.number().min(0).optional(),
        sortBy: z
          .enum([
            'name',
            'stock',
            'minimum_stock',
            'average_price',
            'stock_value',
            'created_at',
            'warehouse_stock',
          ])
          .default('name'),
        sortOrder: sortOrderSchema.default('asc'),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).max(5000).default(0),
      }),
      readOnly: true,
      execute: (input) =>
        this.inventoryQuery.searchProducts({
          search: input.search as string | undefined,
          categoryId: input.categoryId as number | undefined,
          subfamilyId: input.subfamilyId as number | undefined,
          familyId: input.familyId as number | undefined,
          warehouseId: input.warehouseId as number | undefined,
          supplierId: input.supplierId as number | undefined,
          manufacturerId: input.manufacturerId as number | undefined,
          stockStatus: input.stockStatus as Parameters<
            InventoryQueryService['searchProducts']
          >[0]['stockStatus'],
          minStock: input.minStock as number | undefined,
          maxStock: input.maxStock as number | undefined,
          minPrice: input.minPrice as number | undefined,
          maxPrice: input.maxPrice as number | undefined,
          sortBy: input.sortBy as Parameters<
            InventoryQueryService['searchProducts']
          >[0]['sortBy'],
          sortOrder: input.sortOrder as 'asc' | 'desc',
          limit: input.limit as number,
          offset: input.offset as number,
        }),
    });

    this.register({
      name: 'get_product',
      description:
        'Get the full profile of one product by exact productId or exact full product name. Returns stock totals, minimumStock, stockStatus, averagePrice, stockValue, unit, TVA, classification hierarchy (family/subfamily/category), full per-warehouse stock breakdown, warehouseStockSum, stockMatchesWarehouses (whether product.stock equals the sum of per-warehouse quantities), linked suppliers and manufacturers with contacts, createdAt/updatedAt. Use search_products first if you only know a partial name; if multiple products share the exact name, the tool returns their ids so you can retry with productId. Prefer this tool after identifying candidates.',
      schema: z.object({
        productId: z.number().int().positive().optional(),
        name: z.string().trim().min(1).max(255).optional(),
      }),
      readOnly: true,
      execute: async (input) => {
        if (!input.productId && !input.name) {
          throw new AgentToolError(
            'INVALID_INPUT',
            'Provide either productId or name.',
            'Use search_products to find a product first.',
          );
        }
        return this.inventoryQuery.getProduct({
          productId: input.productId as number | undefined,
          name: input.name as string | undefined,
        });
      },
    });

    this.register({
      name: 'get_warehouse_stock',
      description:
        'Inspect stock held in one specific warehouse. Requires warehouseId (resolve via list_reference_data resource "warehouses"). Returns warehouse identity, a summary for the filtered scope (total linked products, total quantity, estimated value at average cost, out-of-stock, low-stock, negative-stock, below-minimum counts), and paginated product rows with warehouseStock (quantity in this warehouse), totalProductStock (all warehouses), minimumStock, stockStatus computed by comparing warehouseStock with the product minimumStock, averagePrice, and warehouseStockValue. Supports search by partial product name, categoryId, familyId, stockStatus, sorting, and limit/offset. Note: the same global minimumStock is used per warehouse, so stockStatus here reflects the per-warehouse quantity.',
      schema: z.object({
        warehouseId: z.number().int().positive(),
        search: z.string().trim().min(1).max(100).optional(),
        categoryId: z.number().int().positive().optional(),
        familyId: z.number().int().positive().optional(),
        stockStatus: stockStatusSchema.optional(),
        sortBy: z
          .enum([
            'name',
            'stock',
            'minimum_stock',
            'average_price',
            'stock_value',
          ])
          .default('stock'),
        sortOrder: sortOrderSchema.default('desc'),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).max(5000).default(0),
      }),
      readOnly: true,
      execute: (input) =>
        this.inventoryQuery.getWarehouseStock({
          warehouseId: input.warehouseId as number,
          search: input.search as string | undefined,
          categoryId: input.categoryId as number | undefined,
          familyId: input.familyId as number | undefined,
          stockStatus: input.stockStatus as Parameters<
            InventoryQueryService['getWarehouseStock']
          >[0]['stockStatus'],
          sortBy: input.sortBy as Parameters<
            InventoryQueryService['getWarehouseStock']
          >[0]['sortBy'],
          sortOrder: input.sortOrder as 'asc' | 'desc',
          limit: input.limit as number,
          offset: input.offset as number,
        }),
    });

    this.register({
      name: 'get_stock_health',
      description:
        'Run a dedicated stock-health analysis for reports and audits. Returns a summary (total products in scope, total quantity and estimated value at average cost, out-of-stock count, low-stock count where 0 < stock < minimumStock, negative-stock count, healthy count, below-minimum count where stock < minimumStock), ranked lists of out-of-stock, low-stock (largest shortage first), and negative-stock products, and optional grouped metrics when groupBy is category or warehouse. By default scope is total product stock across all warehouses; if warehouseId is provided, scope is stock held in that warehouse compared against each product minimumStock. Filter by categoryId, familyId, supplierId. Lists are truncated to limit; totals in summary are complete for the scope.',
      schema: z.object({
        warehouseId: z.number().int().positive().optional(),
        categoryId: z.number().int().positive().optional(),
        familyId: z.number().int().positive().optional(),
        supplierId: z.number().int().positive().optional(),
        groupBy: z.enum(['category', 'warehouse']).optional(),
        limit: z.number().int().min(1).max(50).default(20),
      }),
      readOnly: true,
      execute: (input) =>
        this.inventoryQuery.getStockHealth({
          warehouseId: input.warehouseId as number | undefined,
          categoryId: input.categoryId as number | undefined,
          familyId: input.familyId as number | undefined,
          supplierId: input.supplierId as number | undefined,
          groupBy: input.groupBy as 'category' | 'warehouse' | undefined,
          limit: input.limit as number,
        }),
    });

    this.register({
      name: 'get_stock_movements',
      description:
        'Get the chronological stock movement history for one product, derived from source documents rather than a stock ledger. Requires productId (resolve via search_products or get_product). Returns per-item movement rows from confirmed imports (inbound, per warehouse, with supplier, unit price, value, bonDeCommande, bonDeLivraison), confirmed exports (outbound per warehouse for construction-site and external exports, or warehouse transfers with fromWarehouse and toWarehouse where stockEffect is "transfer" and total product stock is unchanged), and confirmed returns (stockEffect is "unknown" because the restock choice is not persisted; quantities are shown with bonRetour, reason, and site). Optional warehouseId filters to movements attributable to that warehouse (returns are excluded because they have no warehouse); dateFrom/dateTo filter the business document date in YYYY-MM-DD; includePending=true also returns unconfirmed documents marked stockEffect "pending"; limit/offset paginate after merging sources. Use this for movement-history, traceability, or "what happened to this product" questions, not for current stock quantities.',
      schema: z.object({
        productId: z.number().int().positive(),
        warehouseId: z.number().int().positive().optional(),
        dateFrom: isoDateSchema.optional(),
        dateTo: isoDateSchema.optional(),
        includePending: z.boolean().default(false),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).max(5000).default(0),
      }),
      readOnly: true,
      execute: (input) =>
        this.inventoryQuery.getStockMovements({
          productId: input.productId as number,
          warehouseId: input.warehouseId as number | undefined,
          dateFrom: input.dateFrom as string | undefined,
          dateTo: input.dateTo as string | undefined,
          includePending: input.includePending as boolean,
          limit: input.limit as number,
          offset: input.offset as number,
        }),
    });
  }

  private register(tool: AgentToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  /** Tool declarations sent to the LLM provider. */
  getDefinitions(): AiToolDefinition[] {
    return Array.from(this.tools.values()).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: toToolJsonSchema(tool.schema),
    }));
  }

  /**
   * Executes a tool by name with raw arguments from the model.
   * Always resolves to a structured result instead of throwing so failures
   * can be reported back to the model as data.
   */
  async execute(
    name: string,
    rawArguments: unknown,
    context: AgentToolContext = {},
  ): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN_TOOL',
          message: `Tool "${name}" does not exist.`,
          hint: 'Use only the tools provided in this request.',
        },
      };
    }

    let parsedArguments: unknown = rawArguments ?? {};
    if (typeof rawArguments === 'string') {
      const trimmed = rawArguments.trim();
      if (!trimmed) {
        parsedArguments = {};
      } else {
        try {
          parsedArguments = JSON.parse(trimmed);
        } catch {
          return {
            ok: false,
            error: {
              code: 'INVALID_ARGUMENT',
              message: 'Tool arguments were not valid JSON.',
              hint: 'Call the tool again with a valid JSON object.',
            },
          };
        }
      }
    }

    const parsed = tool.schema.safeParse(parsedArguments);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ARGUMENT',
          message: 'Tool arguments failed validation.',
          issues: describeZodIssues(parsed.error),
        },
      };
    }

    try {
      const data = await tool.execute(
        parsed.data as Record<string, unknown>,
        context,
      );
      return {
        ok: true,
        asOf: new Date().toISOString(),
        data,
      };
    } catch (error) {
      if (error instanceof AgentToolError) {
        return {
          ok: false,
          error: {
            code: error.code,
            message: error.message,
            ...(error.hint ? { hint: error.hint } : {}),
          },
        };
      }

      this.logger.error(
        `Tool "${name}" failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: `Tool "${name}" failed while retrieving data.`,
        },
      };
    }
  }
}
