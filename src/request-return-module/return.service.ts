// src/returns-module/product-return.service.ts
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
import { Return } from './entities/return.entity';
import { ReturnItem } from './entities/return-item.entity';
import { Product } from '../product-module/entities/product.entity';
import { addProductStock } from '../product-module/utils/warehouse-stock.util';
import { ConstructionSite } from '../construction-site-module/entities/construction-site.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { CreateReturnDto } from './dto/create-return.dto';
import { CreateMobileReturnDto } from './dto/create-mobile-return.dto';
import { ListReturnDto } from './dto/list-return.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';
import { ConfirmReturnDto } from './dto/confirm-return.dto';
import { PdfGenerationService } from 'src/common/document-generation/document-generation.service';
import {
  buildGroupedExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';

@Injectable()
export class ProductReturnService {
  private readonly logger = new Logger(ProductReturnService.name);

  constructor(
    @InjectRepository(Return)
    private readonly returnRepository: Repository<Return>,
    @InjectRepository(ReturnItem)
    private readonly returnItemRepository: Repository<ReturnItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(ConstructionSite)
    private readonly constructionSiteRepository: Repository<ConstructionSite>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
    private readonly documentService: PdfGenerationService,
  ) {}

  /** Builds a grouped .xlsx workbook containing every return and its product items. */
  async exportToExcel(): Promise<Buffer> {
    const returns = await this.returnRepository.find({
      relations: [
        'constructionSite',
        'account',
        'returnItems',
        'returnItems.product',
      ],
      order: { createdAt: 'DESC' },
    });

    return buildGroupedExcelBuffer({
      sheetName: 'Retours',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'date', width: 18, numFmt: 'dd/mm/yyyy' },
        { header: 'Statut', key: 'confirmed', width: 14 },
        { header: 'Chantier', key: 'constructionSite', width: 24 },
        { header: 'Compte', key: 'account', width: 22 },
        { header: 'Transporteur', key: 'transporterName', width: 22 },
        {
          header: 'Matricule transporteur',
          key: 'transporterMatricule',
          width: 22,
        },
        { header: 'Observation', key: 'observation', width: 28 },
        { header: 'Nb produits', key: 'itemCount', width: 12 },
        { header: 'Produit', key: 'product', width: 32 },
        {
          header: 'Quantité retournée',
          key: 'returnedStock',
          width: 18,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        { header: 'Motif', key: 'reason', width: 26 },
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
      groups: returns.map((ret) => ({
        row: {
          id: ret.id,
          date: ret.date ? new Date(ret.date) : '',
          confirmed: ret.confirmed ? 'Confirmé' : 'En attente',
          constructionSite:
            ret.constructionSite?.name ?? ret.constructionSiteName ?? '',
          account: ret.account
            ? `${ret.account.firstname} ${ret.account.lastname}`
            : '',
          transporterName: ret.transporterName ?? '',
          transporterMatricule: ret.transporterMatricule ?? '',
          observation: ret.observation ?? '',
          itemCount: ret.returnItems?.length ?? 0,
          product: '',
          returnedStock: '',
          reason: '',
          createdAt: ret.createdAt,
          updatedAt: ret.updatedAt,
        },
        children: (ret.returnItems ?? []).map((item) => ({
          id: '',
          date: '',
          confirmed: '',
          constructionSite: '',
          account: '',
          transporterName: '',
          transporterMatricule: '',
          observation: '',
          itemCount: '',
          product: item.product?.name ?? '',
          returnedStock: Number(item.returnedStock),
          reason: item.reason ?? '',
          createdAt: '',
          updatedAt: '',
        })),
      })),
    });
  }

  async create(
    createDto: CreateReturnDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Return>> {
    // Validate products exist
    if (!createDto.returnItems || createDto.returnItems.length === 0) {
      throw new BadRequestException(
        'Le retour doit contenir au moins un article',
      );
    }

    for (const item of createDto.returnItems) {
      const product = await this.productRepository.findOne({
        where: { id: item.productId },
      });
      if (!product) {
        throw new NotFoundException(
          `Produit avec l'ID ${item.productId} introuvable`,
        );
      }
      if (item.returnedStock <= 0) {
        throw new BadRequestException(
          `La quantité retournée pour le produit "${product.name}" doit être supérieure à zéro`,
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

    const returnData: DeepPartial<Return> = {
      date: createDto.date,
      observation: createDto.observation,
      confirmed: false,
      constructionSite: { id: createDto.constructionSiteId } as any,
      constructionSiteName: constructionSite.name,
      account: { id: createDto.accountId } as any,
      returnItems: createDto.returnItems.map((item) => ({
        product: { id: item.productId } as any,
        returnedStock: item.returnedStock,
        reason: item.reason,
      })),
    };

    const returnEntity = this.returnRepository.create(returnData);
    const savedReturn = await this.returnRepository.save(returnEntity);

    this.notificationsService
      .create(
        {
          message: `Nouveau retour créé le ${new Date(savedReturn.date).toLocaleDateString()}`,
          type: NotificationType.NEW_RETURN,
        },
        actorAccountId,
      )
      .catch(() => {});

    const returnWithRelations = await this.returnRepository.findOne({
      where: { id: savedReturn.id } as FindOptionsWhere<Return>,
      relations: [
        'returnItems',
        'returnItems.product',
        'constructionSite',
        'account',
      ],
    });

    return successResponse(returnWithRelations!, 'Retour créé avec succès');
  }

  /**
   * Create a product return from the mobile app.
   *
   * The account is resolved from the authenticated user's JWT instead of
   * being provided in the body, and the date defaults to today when omitted.
   * Only protected by authentication, no role-based permission required.
   */
  async createForAccount(
    accountId: number,
    createDto: CreateMobileReturnDto,
  ): Promise<SuccessResponse<Return>> {
    return this.create(
      {
        date: createDto.date ?? new Date().toISOString().split('T')[0],
        observation: createDto.observation,
        constructionSiteId: createDto.constructionSiteId,
        accountId,
        returnItems: createDto.returnItems,
      },
      accountId,
    );
  }

  /**
   * List the returns filed by the given account (mobile app history).
   *
   * Reuses findFiltered with an accountId filter so pagination and ordering
   * stay consistent with the dashboard. Only protected by authentication,
   * no role-based permission required.
   */
  async findMyReturns(
    accountId: number,
    page: number = 1,
    pageSize?: number,
  ): Promise<
    SuccessResponse<{
      items: Return[];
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

  async findFiltered(listDto: ListReturnDto): Promise<
    SuccessResponse<{
      items: Return[];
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

    const where: FindOptionsWhere<Return> = {};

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

      // Product filter via ReturnItem
      if (listDto.filters.productId) {
        const matchingItems = await this.returnItemRepository.find({
          where: { product: { id: listDto.filters.productId } as any },
          relations: ['return'],
        });
        const matchingIds = [
          ...new Set(matchingItems.map((item) => item.return.id)),
        ];
        if (matchingIds.length === 0) {
          return successResponse(
            { items: [], total: 0, page, pageSize, lastPage: true },
            'Retours récupérés avec succès',
          );
        }
        (where as any).id = In(matchingIds);
      }
    }

    const [items, total] = await this.returnRepository.findAndCount({
      where,
      relations: [
        'returnItems',
        'returnItems.product',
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
      'Retours récupérés avec succès',
    );
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const returnEntity = await this.returnRepository.findOne({
      where: { id } as FindOptionsWhere<Return>,
      relations: ['returnItems'],
    });

    if (!returnEntity) {
      throw new NotFoundException(`Retour avec l'ID ${id} introuvable`);
    }

    await this.returnRepository.remove(returnEntity);
    return successResponse(null, 'Retour supprimé avec succès');
  }

  // Inside ProductReturnService class

  async findOne(id: number): Promise<SuccessResponse<Return>> {
    const returnEntity = await this.returnRepository.findOne({
      where: { id } as FindOptionsWhere<Return>,
      relations: [
        'returnItems',
        'returnItems.product',
        'constructionSite',
        'account',
      ],
    });

    if (!returnEntity) {
      throw new NotFoundException(`Retour avec l'ID ${id} introuvable`);
    }

    return successResponse(returnEntity, 'Retour récupéré avec succès');
  }

  async confirm(
    id: number,
    confirmDto: ConfirmReturnDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Return>> {
    // 1. Fetch the return with all items and their products
    const returnEntity = await this.returnRepository.findOne({
      where: { id } as FindOptionsWhere<Return>,
      relations: ['returnItems', 'returnItems.product'],
    });

    if (!returnEntity) {
      throw new NotFoundException(`Retour avec l'ID ${id} introuvable`);
    }

    if (returnEntity.confirmed) {
      throw new ConflictException('Ce retour est déjà confirmé');
    }

    if (!returnEntity.returnItems || returnEntity.returnItems.length === 0) {
      throw new BadRequestException(
        'Impossible de confirmer un retour sans articles',
      );
    }

    // 2. Build a map of restock decisions from the DTO
    const restockMap = new Map<number, boolean>();
    for (const item of confirmDto.items) {
      if (restockMap.has(item.productId)) {
        throw new BadRequestException(
          `Produit ID ${item.productId} en double dans la confirmation`,
        );
      }
      restockMap.set(item.productId, item.restock);
    }

    // 3. Validate that each product in the return has a decision
    const missingProductIds = returnEntity.returnItems
      .filter((item) => !restockMap.has(item.product.id))
      .map((item) => item.product.id);

    if (missingProductIds.length > 0) {
      throw new BadRequestException(
        `Décision de restock manquante pour les produits : ${missingProductIds.join(', ')}`,
      );
    }

    // 4. Process stock updates only for restock = true
    for (const returnItem of returnEntity.returnItems) {
      const shouldRestock = restockMap.get(returnItem.product.id);

      if (shouldRestock) {
        const product = await this.productRepository.findOne({
          where: { id: returnItem.product.id },
        });

        if (product) {
          addProductStock(product, Number(returnItem.returnedStock));
          await this.productRepository.save(product);
        }
      }
    }

    try {
      const generatedDocument =
        await this.documentService.generateBonDeRetourForRetour(returnEntity);

      returnEntity.bonRetour = generatedDocument.filename;
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour le retour ${returnEntity.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    // 5. Attach transporter information and mark as confirmed
    returnEntity.transporterName = confirmDto.transporterName;
    returnEntity.transporterMatricule = confirmDto.transporterMatricule;
    returnEntity.confirmed = true;

    const confirmedReturn = await this.returnRepository.save(returnEntity);

    this.notificationsService
      .create(
        {
          message: `Retour confirmé le ${new Date(confirmedReturn.date).toLocaleDateString()}`,
          type: NotificationType.RETURN_CONFIRMED,
        },
        actorAccountId,
      )
      .catch(() => {});

    // 6. Reload with relations for response
    const fullReturn = await this.returnRepository.findOne({
      where: { id: confirmedReturn.id } as FindOptionsWhere<Return>,
      relations: [
        'returnItems',
        'returnItems.product',
        'constructionSite',
        'account',
      ],
    });

    return successResponse(fullReturn!, 'Retour confirmé avec succès');
  }
}
