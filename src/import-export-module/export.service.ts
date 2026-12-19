// src/import-export-module/export.service.ts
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
import { Export, ExportType } from './entities/export.entity';
import { ExportItem } from './entities/export-item.entity';
import { Product } from '../product-module/entities/product.entity';
import { deductProductStock } from '../product-module/utils/warehouse-stock.util';
import { Warehouse } from '../configuration-module/entities/warehouse.entity';
import { ConstructionSite } from '../construction-site-module/entities/construction-site.entity';
import { CreateExportDto } from './dto/create-export.dto';
import { UpdateExportDto } from './dto/update-export.dto';
import { ListExportDto } from './dto/list-export.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { Account } from 'src/accounts-module/entities/account.entity';
import { NotificationsService } from 'src/notifications-module/notifications.service';
import { NotificationType } from 'src/notifications-module/enums/notification-type.enum';
import { PdfGenerationService } from 'src/common/document-generation/document-generation.service';
import {
  buildGroupedExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    @InjectRepository(Export)
    private readonly exportRepository: Repository<Export>,
    @InjectRepository(ExportItem)
    private readonly exportItemRepository: Repository<ExportItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Warehouse)
    private readonly warehouseRepository: Repository<Warehouse>,
    @InjectRepository(ConstructionSite)
    private readonly constructionSiteRepository: Repository<ConstructionSite>,
    private readonly configService: ConfigService,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    private readonly notificationsService: NotificationsService,
    private readonly documentService: PdfGenerationService,
  ) {}

  /** Builds a grouped .xlsx workbook containing every export and its product items. */
  async exportToExcel(): Promise<Buffer> {
    const exports = await this.exportRepository.find({
      relations: [
        'warehouse',
        'constructionSite',
        'account',
        'exportItems',
        'exportItems.product',
      ],
      order: { createdAt: 'DESC' },
    });

    const exportTypeLabels: Record<ExportType, string> = {
      [ExportType.TO_WAREHOUSE]: 'Vers dépôt',
      [ExportType.TO_CONSTRUCTION_SITE]: 'Vers chantier',
      [ExportType.EXTERNAL]: 'Externe',
    };

    return buildGroupedExcelBuffer({
      sheetName: 'Sorties',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'date', width: 18, numFmt: 'dd/mm/yyyy' },
        { header: 'Statut', key: 'confirmed', width: 14 },
        { header: 'Type', key: 'exportType', width: 16 },
        { header: 'Dépôt', key: 'warehouse', width: 22 },
        { header: 'Chantier', key: 'constructionSite', width: 24 },
        { header: 'Entreprise', key: 'entrepriseName', width: 22 },
        { header: 'Client', key: 'clientName', width: 22 },
        { header: 'Matricule fiscale', key: 'matriculeFiscale', width: 20 },
        { header: 'Adresse', key: 'address', width: 26 },
        { header: 'Avec transporteur', key: 'withTransporter', width: 18 },
        { header: 'Transporteur', key: 'transporterName', width: 22 },
        {
          header: 'Matricule transporteur',
          key: 'transporterMatricule',
          width: 22,
        },
        { header: 'Compte', key: 'account', width: 22 },
        { header: 'Observation', key: 'observation', width: 28 },
        { header: 'Nb produits', key: 'itemCount', width: 12 },
        { header: 'Produit', key: 'product', width: 32 },
        {
          header: 'Quantité sortie',
          key: 'exitedStock',
          width: 16,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        {
          header: 'Prix unitaire',
          key: 'unitPrice',
          width: 16,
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
      groups: exports.map((exp) => ({
        row: {
          id: exp.id,
          date: exp.date ? new Date(exp.date) : '',
          confirmed: exp.confirmed ? 'Confirmée' : 'En attente',
          exportType: exportTypeLabels[exp.exportType] ?? exp.exportType ?? '',
          warehouse: exp.warehouse?.name ?? '',
          constructionSite:
            exp.constructionSite?.name ?? exp.constructionSiteName ?? '',
          entrepriseName: exp.entrepriseName ?? '',
          clientName: exp.clientName ?? '',
          matriculeFiscale: exp.matriculeFiscale ?? '',
          address: exp.address ?? '',
          withTransporter: exp.withTransporter ? 'Oui' : 'Non',
          transporterName: exp.transporterName ?? '',
          transporterMatricule: exp.transporterMatricule ?? '',
          account: exp.account
            ? `${exp.account.firstname} ${exp.account.lastname}`
            : '',
          observation: exp.observation ?? '',
          itemCount: exp.exportItems?.length ?? 0,
          product: '',
          exitedStock: '',
          unitPrice: '',
          createdAt: exp.createdAt,
          updatedAt: exp.updatedAt,
        },
        children: (exp.exportItems ?? []).map((item) => ({
          id: '',
          date: '',
          confirmed: '',
          exportType: '',
          warehouse: '',
          constructionSite: '',
          entrepriseName: '',
          clientName: '',
          matriculeFiscale: '',
          address: '',
          withTransporter: '',
          transporterName: '',
          transporterMatricule: '',
          account: '',
          observation: '',
          itemCount: '',
          product: item.product?.name ?? '',
          exitedStock: Number(item.exitedStock),
          unitPrice: Number(item.unitPrice),
          createdAt: '',
          updatedAt: '',
        })),
      })),
    });
  }

  async create(
    createExportDto: CreateExportDto,
  ): Promise<SuccessResponse<Export>> {
    // Validate products exist

    if (createExportDto.exportItems && createExportDto.exportItems.length > 0) {
      for (const item of createExportDto.exportItems) {
        const product = await this.productRepository.findOne({
          where: { id: item.productId },
        });
        if (!product) {
          throw new NotFoundException(
            `Produit avec l'ID ${item.productId} introuvable`,
          );
        }

        const currentStock = Number(product.stock);
        const exitedStock = Number(item.exitedStock);

        if (currentStock < exitedStock) {
          throw new BadRequestException(
            `Stock insuffisant pour le produit "${product.name}". ` +
              `Stock actuel: ${currentStock}, quantité demandée: ${exitedStock}`,
          );
        }
      }
    }

    // Validate warehouse if exportType is to-warehouse
    if (createExportDto.exportType === ExportType.TO_WAREHOUSE) {
      if (!createExportDto.warehouseId) {
        throw new BadRequestException(
          'Un entrepôt est requis pour une exportation de type "to-warehouse"',
        );
      }
      const warehouse = await this.warehouseRepository.findOne({
        where: { id: createExportDto.warehouseId },
      });
      if (!warehouse) {
        throw new NotFoundException(
          `Entrepôt avec l'ID ${createExportDto.warehouseId} introuvable`,
        );
      }
    }

    // Validate construction site if exportType is to-construction-site
    if (
      createExportDto.exportType === ExportType.TO_CONSTRUCTION_SITE &&
      !createExportDto.constructionSiteId
    ) {
      throw new BadRequestException(
        'Un chantier est requis pour une exportation de type "to-construction-site"',
      );
    }

    let constructionSiteName: string | null = null;
    if (createExportDto.constructionSiteId) {
      const constructionSite = await this.constructionSiteRepository.findOne({
        where: { id: createExportDto.constructionSiteId },
      });
      if (!constructionSite) {
        throw new NotFoundException(
          `Chantier avec l'ID ${createExportDto.constructionSiteId} introuvable`,
        );
      }
      constructionSiteName = constructionSite.name;
    }

    const account = await this.accountRepository.findOne({
      where: { id: createExportDto.accountId },
    });
    if (!account) {
      throw new NotFoundException(
        `Compte avec l'ID ${createExportDto.accountId} introuvable`,
      );
    }

    // Determine withTransporter and transporter fields
    let withTransporter = false;
    let transporterName: string | undefined = undefined;
    let transporterMatricule: string | undefined = undefined;

    if (
      createExportDto.exportType === ExportType.TO_WAREHOUSE ||
      createExportDto.exportType === ExportType.TO_CONSTRUCTION_SITE
    ) {
      withTransporter = true;
      transporterName = createExportDto.transporterName ?? undefined;
      transporterMatricule = createExportDto.transporterMatricule ?? undefined;
    } else if (createExportDto.exportType === ExportType.EXTERNAL) {
      withTransporter = createExportDto.withTransporter ?? false;
      if (withTransporter) {
        transporterName = createExportDto.transporterName ?? undefined;
        transporterMatricule =
          createExportDto.transporterMatricule ?? undefined;
      }
    }

    // Build the entity data with explicit DeepPartial<Export> type
    // to avoid excess property checking issues
    const exportData: DeepPartial<Export> = {
      date: createExportDto.date, // string — TypeORM converts it, matching ImportService pattern
      observation: createExportDto.observation,
      confirmed: false,
      exportType: createExportDto.exportType,
      warehouse: createExportDto.warehouseId
        ? ({ id: createExportDto.warehouseId } as any)
        : undefined, // ← undefined instead of null
      constructionSite: createExportDto.constructionSiteId
        ? ({ id: createExportDto.constructionSiteId } as any)
        : undefined, // ← undefined instead of null
      constructionSiteName,
      entrepriseName: createExportDto.entrepriseName ?? undefined,
      address: createExportDto.address ?? undefined,
      matriculeFiscale: createExportDto.matriculeFiscale ?? undefined,
      clientName: createExportDto.clientName ?? undefined,
      withTransporter,
      transporterName,
      transporterMatricule,
      account: { id: createExportDto.accountId } as any,
      exportItems: createExportDto.exportItems?.map((item) => ({
        product: { id: item.productId } as any,
        exitedStock: item.exitedStock,
        unitPrice: item.unitPrice,
      })),
    };

    const exportEntity = this.exportRepository.create(exportData);
    const savedExport = await this.exportRepository.save(exportEntity);

    this.notificationsService
      .create({
        message: `Nouvelle exportation créée le ${new Date(savedExport.date).toLocaleDateString()}`,
        type: NotificationType.NEW_EXPORT,
      })
      .catch(() => {});

    const exportWithRelations = (await this.exportRepository.findOne({
      where: { id: savedExport.id } as FindOptionsWhere<Export>,
      relations: [
        'exportItems',
        'exportItems.product',
        'warehouse',
        'constructionSite',
        'account',
      ],
    })) as Export;

    return successResponse(
      exportWithRelations,
      'Exportation créée avec succès',
    );
  }

  async findAll(): Promise<SuccessResponse<Export[]>> {
    const exports = await this.exportRepository.find({
      relations: [
        'exportItems',
        'exportItems.product',
        'warehouse',
        'constructionSite',
      ],
      order: { createdAt: 'DESC' },
    });
    return successResponse(exports, 'Exportations récupérées avec succès');
  }

  async findFiltered(listExportDto: ListExportDto): Promise<
    SuccessResponse<{
      items: Export[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listExportDto.page ?? 1;
    let pageSize = listExportDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: FindOptionsWhere<Export> = {};

    if (listExportDto.filters) {
      if (listExportDto.filters.accountId) {
        where.account = { id: listExportDto.filters.accountId } as any;
      }

      if (listExportDto.filters.observation) {
        where.observation = ILike(`%${listExportDto.filters.observation}%`);
      }

      if (listExportDto.filters.exportType) {
        where.exportType = listExportDto.filters.exportType;
      }

      if (listExportDto.filters.warehouseId) {
        where.warehouse = {
          id: listExportDto.filters.warehouseId,
        } as any;
      }

      if (listExportDto.filters.constructionSiteId) {
        where.constructionSite = {
          id: listExportDto.filters.constructionSiteId,
        } as any;
      }

      if (listExportDto.filters.confirmed !== undefined) {
        where.confirmed = listExportDto.filters.confirmed;
      }

      if (listExportDto.filters.dateFrom && listExportDto.filters.dateTo) {
        where.date = Between(
          new Date(listExportDto.filters.dateFrom),
          new Date(listExportDto.filters.dateTo),
        );
      } else if (listExportDto.filters.dateFrom) {
        where.date = Between(
          new Date(listExportDto.filters.dateFrom),
          new Date('9999-12-31'),
        );
      } else if (listExportDto.filters.dateTo) {
        where.date = Between(
          new Date('1970-01-01'),
          new Date(listExportDto.filters.dateTo),
        );
      }

      // --- Item-level filters ---
      const exportItemWhere: FindOptionsWhere<ExportItem> = {};

      if (listExportDto.filters.productId) {
        exportItemWhere.product = {
          id: listExportDto.filters.productId,
        } as any;
      }

      if (Object.keys(exportItemWhere).length > 0) {
        const matchingItems = await this.exportItemRepository.find({
          where: exportItemWhere,
          relations: ['export'],
        });

        const matchingExportIds = [
          ...new Set(matchingItems.map((item) => item.export.id)),
        ];

        if (matchingExportIds.length === 0) {
          return successResponse(
            { items: [], total: 0, page, pageSize, lastPage: true },
            'Exportations récupérées avec succès',
          );
        }

        (where as any).id = In(matchingExportIds);
      }
    }

    const [items, total] = await this.exportRepository.findAndCount({
      where,
      relations: [
        'exportItems',
        'exportItems.product',
        'warehouse',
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
      'Exportations récupérées avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<Export>> {
    const exportEntity = await this.exportRepository.findOne({
      where: { id } as FindOptionsWhere<Export>,
      relations: [
        'exportItems',
        'exportItems.product',
        'warehouse',
        'constructionSite',
      ],
    });
    if (!exportEntity) {
      throw new NotFoundException(`Exportation avec l'ID ${id} introuvable`);
    }
    return successResponse(exportEntity, 'Exportation récupérée avec succès');
  }

  async update(
    id: number,
    updateExportDto: UpdateExportDto,
  ): Promise<SuccessResponse<Export>> {
    const result = await this.findOne(id);
    const exportEntity = result.data;

    // Prevent updating a confirmed export
    if (exportEntity.confirmed) {
      throw new ConflictException(
        'Impossible de modifier une exportation déjà confirmée',
      );
    }

    // Update scalar fields
    if (updateExportDto.date !== undefined) {
      exportEntity.date = new Date(updateExportDto.date);
    }
    if (updateExportDto.observation !== undefined) {
      exportEntity.observation = updateExportDto.observation;
    }
    if (updateExportDto.exportType !== undefined) {
      exportEntity.exportType = updateExportDto.exportType;
    }

    // Update warehouse
    if (updateExportDto.warehouseId !== undefined) {
      exportEntity.warehouse = { id: updateExportDto.warehouseId } as any;
    }

    // Update construction site
    if (updateExportDto.constructionSiteId !== undefined) {
      const constructionSite = await this.constructionSiteRepository.findOne({
        where: { id: updateExportDto.constructionSiteId },
      });
      if (!constructionSite) {
        throw new NotFoundException(
          `Chantier avec l'ID ${updateExportDto.constructionSiteId} introuvable`,
        );
      }
      exportEntity.constructionSite = constructionSite;
      exportEntity.constructionSiteName = constructionSite.name;
    }

    // Update external fields
    if (updateExportDto.entrepriseName !== undefined) {
      exportEntity.entrepriseName = updateExportDto.entrepriseName;
    }
    if (updateExportDto.address !== undefined) {
      exportEntity.address = updateExportDto.address;
    }
    if (updateExportDto.matriculeFiscale !== undefined) {
      exportEntity.matriculeFiscale = updateExportDto.matriculeFiscale;
    }
    if (updateExportDto.clientName !== undefined) {
      exportEntity.clientName = updateExportDto.clientName;
    }

    // Update transporter fields
    if (updateExportDto.withTransporter !== undefined) {
      exportEntity.withTransporter = updateExportDto.withTransporter;
    }
    if (updateExportDto.transporterName !== undefined) {
      exportEntity.transporterName = updateExportDto.transporterName;
    }
    if (updateExportDto.transporterMatricule !== undefined) {
      exportEntity.transporterMatricule = updateExportDto.transporterMatricule;
    }

    // Handle export items update
    if (updateExportDto.exportItems !== undefined) {
      // Validate products exist
      for (const item of updateExportDto.exportItems) {
        const product = await this.productRepository.findOne({
          where: { id: item.productId },
        });
        if (!product) {
          throw new NotFoundException(
            `Produit avec l'ID ${item.productId} introuvable`,
          );
        }
      }

      // Remove old items
      if (exportEntity.exportItems?.length > 0) {
        await this.exportItemRepository.remove(exportEntity.exportItems);
      }

      // Set new items
      exportEntity.exportItems = updateExportDto.exportItems.map((item) =>
        this.exportItemRepository.create({
          product: { id: item.productId } as any,
          exitedStock: item.exitedStock,
          unitPrice: item.unitPrice,
        }),
      );
    }

    const updatedExport = await this.exportRepository.save(exportEntity);
    return successResponse(
      updatedExport,
      'Exportation mise à jour avec succès',
    );
  }

  async confirm(id: number): Promise<SuccessResponse<Export>> {
    const result = await this.findOne(id);
    const exportEntity = result.data;

    if (exportEntity.confirmed) {
      throw new ConflictException('Cette exportation est déjà confirmée');
    }

    if (!exportEntity.exportItems || exportEntity.exportItems.length === 0) {
      throw new BadRequestException(
        'Impossible de confirmer une exportation sans articles',
      );
    }

    // Phase 1: Validation — check stock sufficiency for ALL items before deducting any
    for (const item of exportEntity.exportItems) {
      if (exportEntity.exportType !== ExportType.TO_WAREHOUSE) {
        const product = await this.productRepository.findOne({
          where: { id: item.product.id },
        });

        if (!product) {
          throw new NotFoundException(
            `Produit avec l'ID ${item.product.id} introuvable`,
          );
        }

        const currentStock = Number(product.stock);
        const exitedStock = Number(item.exitedStock);

        if (currentStock < exitedStock) {
          throw new BadRequestException(
            `Stock insuffisant pour le produit "${product.name}". ` +
              `Stock actuel: ${currentStock}, quantité demandée: ${exitedStock}`,
          );
        }
      }
    }

    // Phase 2: Deduction — all checks passed, proceed with stock deduction
    for (const item of exportEntity.exportItems) {
      if (exportEntity.exportType !== ExportType.TO_WAREHOUSE) {
        const product = await this.productRepository.findOne({
          where: { id: item.product.id },
        });

        if (product) {
          const minimumStock = Number(product.minimumStock);

          // Deduct from the warehouse associations and recompute total stock.
          deductProductStock(product, Number(item.exitedStock));
          const newStock = Number(product.stock);
          await this.productRepository.save(product);

          // Alert when the confirmed export leaves the product out of stock
          // or below its minimum threshold.
          if (newStock <= 0 || newStock < minimumStock) {
            this.notificationsService
              .createStockAlert({
                productId: product.id,
                productName: product.name,
                stock: newStock,
                minimumStock,
              })
              .catch(() => {});
          }
        }
      }
    }

    try {
      const generatedDocument =
        exportEntity.exportType == ExportType.EXTERNAL
          ? await this.documentService.generateBonDeLivraisonForSortie(
              exportEntity,
            )
          : await this.documentService.generateFicheExpeditionForSortie(
              exportEntity,
            );

      exportEntity.ficheExpedition = generatedDocument.filename;
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour l'exportation ${exportEntity.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    exportEntity.confirmed = true;
    const confirmedExport = await this.exportRepository.save(exportEntity);

    return successResponse(
      confirmedExport,
      'Exportation confirmée avec succès',
    );
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const result = await this.findOne(id);
    const exportEntity = result.data;

    await this.exportRepository.remove(exportEntity);
    return successResponse(null, 'Exportation supprimée avec succès');
  }

  async generateDocument(id: number) {
    const exportEntity = await this.exportRepository.findOne({ where: { id } });

    try {
      await this.documentService.generateFicheExpeditionForSortie(
        exportEntity!,
      );
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour l'exportation ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
