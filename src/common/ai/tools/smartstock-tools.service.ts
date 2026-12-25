import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { AiToolDefinition } from '../ai.types';
import { NotificationType } from '../../../notifications-module/enums/notification-type.enum';
import { ExportType } from '../../../import-export-module/entities/export.entity';
import { StockChangeSource } from '../../../product-module/entities/stock-change.entity';
import {
  DOCUMENT_ENTITY_TYPES,
  DOCUMENT_TYPES,
  RECORD_ENTITIES,
} from '../queries/query.types';
import { DiscoveryQueryService } from '../queries/discovery-query.service';
import { InventoryQueryService } from '../queries/inventory-query.service';
import { RecordsQueryService } from '../queries/records-query.service';
import { DocumentsQueryService } from '../documents/documents-query.service';
import { GeneratedDocumentsService } from '../documents/generated-documents.service';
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

const recordEntitySchema = z.enum(RECORD_ENTITIES);
const documentEntitySchema = z.enum(DOCUMENT_ENTITY_TYPES);
const documentTypeSchema = z.enum(DOCUMENT_TYPES);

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
    private readonly recordsQuery: RecordsQueryService,
    private readonly documentsQuery: DocumentsQueryService,
    private readonly generatedDocuments: GeneratedDocumentsService,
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

    this.register({
      name: 'list_records',
      description:
        'List and filter any SmartStock business entity (read-only, paginated). Entities: products, stock_changes, warehouses, families, subfamilies, categories, units, tva, suppliers, manufacturers, imports, exports, product_requests, returns, purchase_requests, construction_sites, tasks, events, notifications. Returns entity, total, returned, hasMore, limit, offset, optional note, and items. Common filters: search (name/text/product name where applicable), dateFrom/dateTo (YYYY-MM-DD; business date or deadline/event date depending on entity), confirmed (imports/exports/product_requests/returns/purchase_requests), productId (documents containing that product, stock_changes), warehouseId (products/imports/exports/warehouse link), supplierId/manufacturerId (products/imports), constructionSiteId (sites/tasks/exports/product_requests/returns), status (construction_sites: not_started|in_progress|completed; tasks: pending|in_progress|completed), overdue (tasks), upcoming (events), source (stock_changes), type (notifications), exportType (exports: to-warehouse|to-construction-site|external), and for products: categoryId/subfamilyId/familyId, stockStatus, minStock/maxStock/minPrice/maxPrice, sortBy/sortOrder. Each list row omits account/recipient identifiers; use get_record for full nested details and documents. For products, search_products/get_stock_health remain available for specialized product workflows.',
      schema: z.object({
        entity: recordEntitySchema,
        search: z.string().trim().min(1).max(100).optional(),
        categoryId: z.number().int().positive().optional(),
        subfamilyId: z.number().int().positive().optional(),
        familyId: z.number().int().positive().optional(),
        confirmed: z.boolean().optional(),
        dateFrom: isoDateSchema.optional(),
        dateTo: isoDateSchema.optional(),
        status: z.string().trim().min(1).max(50).optional(),
        overdue: z.boolean().optional(),
        upcoming: z.boolean().optional(),
        source: z.enum([
          'initial',
          'import',
          'export',
          'return',
          'manual_adjustment',
        ]).optional(),
        type: z
          .enum([
            'new-account',
            'new-import',
            'new-export',
            'new-request',
            'new-return',
            'stock-alert',
            'event-reminder',
            'task-completed',
            'import-confirmed',
            'export-confirmed',
            'purchase-request-confirmed',
            'request-confirmed',
            'return-confirmed',
          ])
          .optional(),
        exportType: z
          .enum(['to-warehouse', 'to-construction-site', 'external'])
          .optional(),
        productId: z.number().int().positive().optional(),
        supplierId: z.number().int().positive().optional(),
        manufacturerId: z.number().int().positive().optional(),
        warehouseId: z.number().int().positive().optional(),
        constructionSiteId: z.number().int().positive().optional(),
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
          .optional(),
        sortOrder: sortOrderSchema.default('asc'),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).max(5000).default(0),
      }),
      readOnly: true,
      execute: (input) =>
        this.recordsQuery.list({
          entity: input.entity as Parameters<
            RecordsQueryService['list']
          >[0]['entity'],
          search: input.search as string | undefined,
          categoryId: input.categoryId as number | undefined,
          subfamilyId: input.subfamilyId as number | undefined,
          familyId: input.familyId as number | undefined,
          confirmed: input.confirmed as boolean | undefined,
          dateFrom: input.dateFrom as string | undefined,
          dateTo: input.dateTo as string | undefined,
          status: input.status as string | undefined,
          overdue: input.overdue as boolean | undefined,
          upcoming: input.upcoming as boolean | undefined,
          source: input.source as StockChangeSource | undefined,
          type: input.type as NotificationType | undefined,
          exportType: input.exportType as ExportType | undefined,
          productId: input.productId as number | undefined,
          supplierId: input.supplierId as number | undefined,
          manufacturerId: input.manufacturerId as number | undefined,
          warehouseId: input.warehouseId as number | undefined,
          constructionSiteId: input.constructionSiteId as number | undefined,
          stockStatus: input.stockStatus as Parameters<
            RecordsQueryService['list']
          >[0]['stockStatus'],
          minStock: input.minStock as number | undefined,
          maxStock: input.maxStock as number | undefined,
          minPrice: input.minPrice as number | undefined,
          maxPrice: input.maxPrice as number | undefined,
          sortBy: input.sortBy as Parameters<
            RecordsQueryService['list']
          >[0]['sortBy'],
          sortOrder: input.sortOrder as 'asc' | 'desc',
          limit: input.limit as number,
          offset: input.offset as number,
        }),
    });

    this.register({
      name: 'get_record',
      description:
        'Get the complete detail of one record for any SmartStock business entity. Entities: products, stock_changes, warehouses, families, subfamilies, categories, units, tva, suppliers, manufacturers, imports, exports, product_requests, returns, purchase_requests, construction_sites, tasks, events, notifications. Detail includes nested relations where applicable: products with per-warehouse stock breakdown/suppliers/manufacturers/TVA/category path; warehouse linked products; supplier/manufacturer linked products; family/subfamily/category hierarchy and linked products; unit/TVA linked products; import items with per-warehouse enteredStock and supplier/manufacturer; export items with per-warehouse exitedStock, warehouse/fromWarehouse/site/transport fields; product request items and site; return items/reasons and site; purchase request items; construction site tasks and related requests/returns/exports; calendar event reminder state; notification aggregate seen/recipient counts. Import/export/product-request/return/purchase-request details also include an attachments/documents list (filename, type, existence, size, URL) for bonDeCommande, bonDeLivraison, ficheExpedition, bonRetour and demandeAchat files. Account/creator/manager/recipient identities are intentionally excluded everywhere. Use list_records first to discover ids.',
      schema: z.object({
        entity: recordEntitySchema,
        id: z.number().int().positive(),
      }),
      readOnly: true,
      execute: (input) =>
        this.recordsQuery.get({
          entity: input.entity as Parameters<
            RecordsQueryService['get']
          >[0]['entity'],
          id: input.id as number,
        }),
    });

    this.register({
      name: 'list_documents',
      description:
        'List attached or generated documents for a business record. Entities and document types: imports (bonDeCommande, bonDeLivraison PDFs/attachments), exports (ficheExpedition or bonDeLivraison HTML/PDF generated files plus the ficheExpedition field), product_requests (ficheExpedition HTML/PDF), returns (bonRetour), purchase_requests (demandeAchat). Requires entity and recordId; optional documentType filters to one type. Returns metadata for each file: type, field (the record field it comes from, or null for generated files found in the record upload folder), filename, relativePath, url, exists, size, modifiedAt, extension, format (html/pdf/text), readable, and a note when missing/unsupported. Use read_document to extract the text of one file. Account/agent documents are not exposed.',
      schema: z.object({
        entity: documentEntitySchema,
        recordId: z.number().int().positive(),
        documentType: documentTypeSchema.optional(),
      }),
      readOnly: true,
      execute: (input) =>
        this.documentsQuery.listDocuments({
          entity: input.entity as Parameters<
            DocumentsQueryService['listDocuments']
          >[0]['entity'],
          recordId: input.recordId as number,
          documentType: input.documentType as Parameters<
            DocumentsQueryService['listDocuments']
          >[0]['documentType'],
        }),
    });

    this.register({
      name: 'read_document',
      description:
        'Read the extracted text of an attached or generated document for a business record (imports, exports, product_requests, returns, purchase_requests). Choose the document with documentType (bonDeCommande, bonDeLivraison, ficheExpedition, bonRetour, demandeAchat) and/or filename; if the record has exactly one existing readable document, it is selected automatically, and if several exist without a selector the tool returns an error listing them. PDF text extraction is best-effort (layout fidelity, scanned/image-only PDFs and unusual fonts may reduce or prevent extraction); HTML files (ficheExpedition, bonDeLivraison, bonRetour, demandeAchat) are converted to clean text preserving table rows. Returns the selected document metadata, extraction info (format, method, textLength, offset, returnedChars, truncated, nextOffset) and the text snippet. Use offset and maxChars to paginate long documents. To find valid record ids use list_records; to see file names/types use list_documents.',
      schema: z.object({
        entity: documentEntitySchema,
        recordId: z.number().int().positive(),
        documentType: documentTypeSchema.optional(),
        filename: z.string().trim().min(1).max(255).optional(),
        offset: z.number().int().min(0).default(0),
        maxChars: z.number().int().min(200).max(20000).default(4000),
      }),
      readOnly: true,
      execute: (input) =>
        this.documentsQuery.readDocument({
          entity: input.entity as Parameters<
            DocumentsQueryService['readDocument']
          >[0]['entity'],
          recordId: input.recordId as number,
          documentType: input.documentType as Parameters<
            DocumentsQueryService['readDocument']
          >[0]['documentType'],
          filename: input.filename as string | undefined,
          offset: input.offset as number,
          maxChars: input.maxChars as number,
        }),
    });

    this.register({
      name: 'generate_document',
      description:
        'Generate a downloadable, self-contained HTML document from HTML body markup and optional CSS, save it in the AI module generated-documents folder, and return a file-card payload: { fileName, type: "text/html", url }. Use ONLY when the user explicitly asks to generate, create, download or export a document, report or formatted file (for example a printable stock report, audit summary or formatted table). Build the HTML and CSS strictly from real data already returned by the read-only tools in this conversation; never invent figures, labels or dates. Pass the document body as html (a fragment or a full HTML document) and optional stylesheet rules as css; the server sanitizes scripts/forms/iframes/event handlers, wraps the content in a complete HTML page with UTF-8 encoding, stores it, and returns { fileName, type, url }. fileName is optional (sanitized to a safe .html name). This tool only writes a generated document file and never modifies SmartStock business data. After calling it, copy the \`data\` object (\`{ fileName, type, url }\`) exactly — without the \`ok\`/\`asOf\` wrapper — into a fenced ```file code block in your final answer so the frontend displays a file card with a download button; never fabricate that JSON or URL, and do not wrap it in another code block or alter the URL.',
      schema: z.object({
        html: z.string().min(1).max(200_000),
        css: z.string().max(100_000).optional(),
        fileName: z.string().trim().min(1).max(120).optional(),
      }),
      readOnly: false,
      execute: (input) =>
        this.generatedDocuments.generate({
          html: input.html as string,
          css: input.css as string | undefined,
          fileName: input.fileName as string | undefined,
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
