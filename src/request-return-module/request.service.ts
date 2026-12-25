// src/requests-module/product-request.service.ts
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import {
  Repository,
  ILike,
  Between,
  FindOptionsWhere,
  In,
  DeepPartial,
} from 'typeorm';
import { ProductRequest } from './entities/request.entity';
import { RequestItem } from './entities/request-items.entity';
import { Product } from '../product-module/entities/product.entity';
import { ConstructionSite } from '../construction-site-module/entities/construction-site.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { CreateProductRequestDto } from './dto/create-product-request.dto';
import { CreateMobileProductRequestDto } from './dto/create-mobile-product-request.dto';
import { ListProductRequestDto } from './dto/list-product-request.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';
import {
  Export,
  ExportType,
} from 'src/import-export-module/entities/export.entity';
import { ExportItem } from 'src/import-export-module/entities/export-item.entity';
import { TurnProductRequestIntoExportDto } from './dto/turn-product-request-into-export.dto';
import { PdfGenerationService } from 'src/common/document-generation/document-generation.service';
import {
  buildGroupedExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';

@Injectable()
export class RequestService {
  private readonly logger = new Logger(RequestService.name);

  constructor(
    @InjectRepository(ProductRequest)
    private readonly requestRepository: Repository<ProductRequest>,
    @InjectRepository(RequestItem)
    private readonly requestItemRepository: Repository<RequestItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(ConstructionSite)
    private readonly constructionSiteRepository: Repository<ConstructionSite>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,

    @InjectRepository(Export)
    private readonly exportRepository: Repository<Export>,
    @InjectRepository(ExportItem)
    private readonly exportItemRepository: Repository<ExportItem>,
    private readonly documentService: PdfGenerationService,
  ) {}

  /** Builds a grouped .xlsx workbook containing every request and its product items. */
  async exportToExcel(): Promise<Buffer> {
    const requests = await this.requestRepository.find({
      relations: [
        'constructionSite',
        'account',
        'requestItems',
        'requestItems.product',
      ],
      order: { createdAt: 'DESC' },
    });

    return buildGroupedExcelBuffer({
      sheetName: 'Demandes',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'date', width: 18, numFmt: 'dd/mm/yyyy' },
        { header: 'Statut', key: 'confirmed', width: 14 },
        { header: 'Chantier', key: 'constructionSite', width: 24 },
        { header: 'Compte', key: 'account', width: 22 },
        { header: 'Observation', key: 'observation', width: 28 },
        { header: 'Nb produits', key: 'itemCount', width: 12 },
        { header: 'Produit', key: 'product', width: 32 },
        {
          header: 'Quantité demandée',
          key: 'requestedStock',
          width: 18,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        {
          header: 'Date de création',
          key: 'createdAt',
          width: 20,
          numFmt: EXCEL_DATE_FORMAT,
        },
        {
          header: 'Date de modification',
          key: 'updatedAt',
          width: 20,
          numFmt: EXCEL_DATE_FORMAT,
        },
      ],
      groups: requests.map((req) => ({
        row: {
          id: req.id,
          date: req.date ? new Date(req.date) : '',
          confirmed: req.confirmed ? 'Confirmée' : 'En attente',
          constructionSite:
            req.constructionSite?.name ?? req.constructionSiteName ?? '',
          account: req.account
            ? `${req.account.firstname} ${req.account.lastname}`
            : '',
          observation: req.observation ?? '',
          itemCount: req.requestItems?.length ?? 0,
          product: '',
          requestedStock: '',
          createdAt: req.createdAt,
          updatedAt: req.updatedAt,
        },
        children: (req.requestItems ?? []).map((item) => ({
          id: '',
          date: '',
          confirmed: '',
          constructionSite: '',
          account: '',
          observation: '',
          itemCount: '',
          product: item.product?.name ?? '',
          requestedStock: Number(item.requestedStock),
          createdAt: '',
          updatedAt: '',
        })),
      })),
    });
  }

  async create(
    createDto: CreateProductRequestDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<ProductRequest>> {
    // Validate products exist
    if (!createDto.requestItems || createDto.requestItems.length === 0) {
      throw new BadRequestException(
        'La demande doit contenir au moins un article',
      );
    }

    for (const item of createDto.requestItems) {
      const product = await this.productRepository.findOne({
        where: { id: item.productId },
      });
      if (!product) {
        throw new NotFoundException(
          `Produit avec l'ID ${item.productId} introuvable`,
        );
      }
      // Extra safety: already enforced by @IsInt() and @Min(1) in DTO
      if (item.requestedStock <= 0) {
        throw new BadRequestException(
          `La quantité demandée pour le produit "${product.name}" doit être supérieure à zéro`,
        );
      }
    }

    // Validate construction site (required)
    const constructionSite = await this.constructionSiteRepository.findOne({
      where: { id: createDto.constructionSiteId },
    });
    if (!constructionSite) {
      throw new NotFoundException(
        `Chantier avec l'ID ${createDto.constructionSiteId} introuvable`,
      );
    }

    // Validate account (required)
    const account = await this.accountRepository.findOne({
      where: { id: createDto.accountId },
    });
    if (!account) {
      throw new NotFoundException(
        `Compte avec l'ID ${createDto.accountId} introuvable`,
      );
    }

    const requestData: DeepPartial<ProductRequest> = {
      date: createDto.date,
      observation: createDto.observation,
      confirmed: false,
      constructionSite: { id: createDto.constructionSiteId } as any,
      constructionSiteName: constructionSite.name,
      account: { id: createDto.accountId } as any,
      requestItems: createDto.requestItems.map((item) => ({
        product: { id: item.productId } as any,
        requestedStock: item.requestedStock,
      })),
    };

    const requestEntity = this.requestRepository.create(requestData);
    const savedRequest = await this.requestRepository.save(requestEntity);

    this.notificationsService
      .create(
        {
          message: `Nouvelle demande créée le ${new Date(savedRequest.date).toLocaleDateString()}`,
          type: NotificationType.NEW_REQUEST,
        },
        actorAccountId,
      )
      .catch(() => {});

    const requestWithRelations = await this.requestRepository.findOne({
      where: { id: savedRequest.id } as FindOptionsWhere<ProductRequest>,
      relations: [
        'requestItems',
        'requestItems.product',
        'constructionSite',
        'account',
      ],
    });

    return successResponse(requestWithRelations!, 'Demande créée avec succès');
  }

  /**
   * Create a product request from the mobile app.
   *
   * The account is resolved from the authenticated user's JWT instead of
   * being provided in the body, and the date defaults to today when omitted.
   * Only protected by authentication, no role-based permission required.
   */
  async createForAccount(
    accountId: number,
    createDto: CreateMobileProductRequestDto,
  ): Promise<SuccessResponse<ProductRequest>> {
    return this.create(
      {
        date: createDto.date ?? new Date().toISOString().split('T')[0],
        observation: createDto.observation,
        constructionSiteId: createDto.constructionSiteId,
        accountId,
        requestItems: createDto.requestItems,
      },
      accountId,
    );
  }

  /**
   * List the requests filed by the given account (mobile app history).
   *
   * Reuses findFiltered with an accountId filter so pagination and ordering
   * stay consistent with the dashboard. Only protected by authentication,
   * no role-based permission required.
   */
  async findMyRequests(
    accountId: number,
    page: number = 1,
    pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: ProductRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.findFiltered({
      page,
      pageSize,
      filters: { accountId },
    });
  }

  async findFiltered(listDto: ListProductRequestDto): Promise<
    SuccessResponse<{
      items: ProductRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listDto.page ?? 1;
    let pageSize = listDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: FindOptionsWhere<ProductRequest> = {};

    if (listDto.filters) {
      if (listDto.filters.accountId) {
        where.account = { id: listDto.filters.accountId } as any;
      }

      if (listDto.filters.constructionSiteId) {
        where.constructionSite = {
          id: listDto.filters.constructionSiteId,
        } as any;
      }

      if (listDto.filters.observation) {
        where.observation = ILike(`%${listDto.filters.observation}%`);
      }

      if (listDto.filters.confirmed !== undefined) {
        where.confirmed = listDto.filters.confirmed;
      }

      if (listDto.filters.dateFrom && listDto.filters.dateTo) {
        where.date = Between(
          new Date(listDto.filters.dateFrom),
          new Date(listDto.filters.dateTo),
        );
      } else if (listDto.filters.dateFrom) {
        where.date = Between(
          new Date(listDto.filters.dateFrom),
          new Date('9999-12-31'),
        );
      } else if (listDto.filters.dateTo) {
        where.date = Between(
          new Date('1970-01-01'),
          new Date(listDto.filters.dateTo),
        );
      }

      // Filter by productId (through request items)
      if (listDto.filters.productId) {
        const matchingItems = await this.requestItemRepository.find({
          where: { product: { id: listDto.filters.productId } as any },
          relations: ['request'],
        });

        const matchingRequestIds = [
          ...new Set(matchingItems.map((item) => item.request.id)),
        ];

        if (matchingRequestIds.length === 0) {
          return successResponse(
            { items: [], total: 0, page, pageSize, lastPage: true },
            'Demandes récupérées avec succès',
          );
        }

        (where as any).id = In(matchingRequestIds);
      }
    }

    const [items, total] = await this.requestRepository.findAndCount({
      where,
      relations: [
        'requestItems',
        'requestItems.product',
        'constructionSite',
        'account',
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
      order: { createdAt: 'DESC' },
    });

    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Demandes récupérées avec succès',
    );
  }

  async confirm(
    id: number,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<ProductRequest>> {
    const requestEntity = await this.requestRepository.findOne({
      where: { id } as FindOptionsWhere<ProductRequest>,
      relations: ['requestItems', 'requestItems.product'],
    });

    if (!requestEntity) {
      throw new NotFoundException(`Demande avec l'ID ${id} introuvable`);
    }

    if (requestEntity.confirmed) {
      throw new ConflictException('Cette demande est déjà confirmée');
    }

    if (
      !requestEntity.requestItems ||
      requestEntity.requestItems.length === 0
    ) {
      throw new BadRequestException(
        'Impossible de confirmer une demande sans articles',
      );
    }

    // Validate that every requested product still exists
    for (const item of requestEntity.requestItems) {
      const product = await this.productRepository.findOne({
        where: { id: item.product.id },
      });

      if (!product) {
        throw new NotFoundException(
          `Produit avec l'ID ${item.product.id} introuvable`,
        );
      }
    }

    try {
      const generatedDocument =
        await this.documentService.generateFicheExpeditionForDemande(
          requestEntity,
        );

      requestEntity.ficheExpedition = generatedDocument.filename;
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour la demande ${requestEntity.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    requestEntity.confirmed = true;
    const confirmedRequest = await this.requestRepository.save(requestEntity);

    this.notificationsService
      .create(
        {
          message: `Demande d'articles confirmée le ${new Date(confirmedRequest.date).toLocaleDateString()}`,
          type: NotificationType.REQUEST_CONFIRMED,
        },
        actorAccountId,
      )
      .catch(() => {});

    return successResponse(confirmedRequest, 'Demande confirmée avec succès');
  }

  async findOne(id: number): Promise<SuccessResponse<ProductRequest>> {
    const requestEntity = await this.requestRepository.findOne({
      where: { id } as FindOptionsWhere<ProductRequest>,
      relations: [
        'requestItems',
        'requestItems.product',
        'constructionSite',
        'account',
      ],
    });

    if (!requestEntity) {
      throw new NotFoundException(`Demande avec l'ID ${id} introuvable`);
    }

    return successResponse(requestEntity, 'Demande récupérée avec succès');
  }

  async turnIntoExport(
    requestId: number,
    dto: TurnProductRequestIntoExportDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Export>> {
    // Fetch the request with its items, products (with linked warehouses),
    // and construction site
    const request = await this.requestRepository.findOne({
      where: { id: requestId },
      relations: [
        'requestItems',
        'requestItems.product',
        'requestItems.product.warehouseStocks',
        'constructionSite',
      ],
    });

    if (!request) {
      throw new NotFoundException(`Demande avec l'ID ${requestId} introuvable`);
    }

    if (!request.confirmed) {
      throw new BadRequestException(
        'Seules les demandes confirmées peuvent être converties en exportation',
      );
    }

    if (!request.requestItems || request.requestItems.length === 0) {
      throw new BadRequestException(
        'La demande ne contient aucun article à exporter',
      );
    }

    // Validate the new account
    const account = await this.accountRepository.findOne({
      where: { id: dto.accountId },
    });
    if (!account) {
      throw new NotFoundException(
        `Compte avec l'ID ${dto.accountId} introuvable`,
      );
    }

    // Validate unit prices: each product in the request must have an entry
    const productIdsInRequest = request.requestItems.map(
      (item) => item.product.id,
    );
    const priceMap = new Map<number, number>();
    for (const up of dto.unitPrices) {
      if (priceMap.has(up.productId)) {
        throw new BadRequestException(
          `Prix unitaire en double pour le produit ID ${up.productId}`,
        );
      }
      priceMap.set(up.productId, up.unitPrice);
    }

    const missingProductIds = productIdsInRequest.filter(
      (id) => !priceMap.has(id),
    );
    if (missingProductIds.length > 0) {
      throw new BadRequestException(
        `Prix unitaire manquant pour les produits : ${missingProductIds.join(', ')}`,
      );
    }

    // Build export entity directly (bypass ExportService to avoid double stock deduction)
    const exportEntity = this.exportRepository.create({
      date: request.date,
      observation: dto.observation ?? request.observation, // override from body if provided
      exportType: ExportType.TO_CONSTRUCTION_SITE,
      confirmed: false, // stock is deducted when the export is confirmed
      withTransporter: true,
      transporterName: dto.transporterName,
      transporterMatricule: dto.transporterMatricule,
      constructionSite: request.constructionSite,
      constructionSiteName:
        request.constructionSite?.name ?? request.constructionSiteName,
      account: account,
      exportItems: request.requestItems.map((item) => {
        const requestedStock = Number(item.requestedStock);
        const stocks = [...(item.product.warehouseStocks ?? [])].sort(
          (a, b) => Number(a.warehouseId) - Number(b.warehouseId),
        );
        let remaining = requestedStock;
        const allocations: Array<{
          warehouse: { id: number };
          exitedStock: number;
        }> = [];

        for (const stock of stocks) {
          if (remaining <= 0) break;
          const available = Number(stock.stock);
          if (available <= 0) continue;
          const take = Math.min(available, remaining);
          allocations.push({
            warehouse: { id: Number(stock.warehouseId) },
            exitedStock: take,
          });
          remaining -= take;
        }

        // Keep the allocation sum equal to the requested quantity even when
        // stock is insufficient; confirmation will report the shortage.
        if (remaining > 0 && allocations.length > 0) {
          allocations[allocations.length - 1].exitedStock += remaining;
        }

        return this.exportItemRepository.create({
          product: item.product,
          exitedStock: requestedStock,
          unitPrice: priceMap.get(item.product.id)!,
          ...(allocations.length > 0
            ? { warehouseStocks: allocations }
            : {}),
        });
      }),
    });

    const savedExport = await this.exportRepository.save(exportEntity);

    // Optional notification
    this.notificationsService
      .create(
        {
          message: `Exportation générée depuis la demande #${requestId}`,
          type: NotificationType.NEW_EXPORT,
        },
        actorAccountId,
      )
      .catch(() => {});

    const fullExport = await this.exportRepository.findOne({
      where: { id: savedExport.id },
      relations: [
        'exportItems',
        'exportItems.product',
        'exportItems.warehouseStocks',
        'exportItems.warehouseStocks.warehouse',
        'fromWarehouse',
        'warehouse',
        'constructionSite',
        'account',
      ],
    });

    return successResponse(
      fullExport!,
      'Demande convertie en exportation avec succès',
    );
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const requestEntity = await this.requestRepository.findOne({
      where: { id } as FindOptionsWhere<ProductRequest>,
      relations: ['requestItems'],
    });

    if (!requestEntity) {
      throw new NotFoundException(`Demande avec l'ID ${id} introuvable`);
    }

    if (requestEntity.confirmed) {
      throw new ConflictException(
        'Impossible de supprimer une demande déjà confirmée',
      );
    }

    await this.requestRepository.remove(requestEntity);
    return successResponse(null, 'Demande supprimée avec succès');
  }
}
