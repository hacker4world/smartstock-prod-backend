import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import {
  Between,
  DeepPartial,
  FindOptionsWhere,
  ILike,
  In,
  Repository,
} from 'typeorm';
import { PurchaseRequest } from './entities/purchase-request.entity';
import { PurchaseRequestItem } from './entities/purchase-request-item.entity';
import { Product } from '../product-module/entities/product.entity';
import { CreatePurchaseRequestDto } from './dto/create-purchase-request.dto';
import { ListPurchaseRequestDto } from './dto/list-purchase-request.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { PdfGenerationService } from 'src/common/document-generation/document-generation.service';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';
import {
  buildGroupedExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';

const PURCHASE_REQUEST_RELATIONS = [
  'purchaseRequestItems',
  'purchaseRequestItems.product',
  'purchaseRequestItems.product.unit',
];

@Injectable()
export class PurchaseRequestService {
  private readonly logger = new Logger(PurchaseRequestService.name);

  constructor(
    @InjectRepository(PurchaseRequest)
    private readonly purchaseRequestRepository: Repository<PurchaseRequest>,
    @InjectRepository(PurchaseRequestItem)
    private readonly purchaseRequestItemRepository: Repository<PurchaseRequestItem>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
    private readonly documentService: PdfGenerationService,
  ) {}

  /** Builds a grouped .xlsx workbook containing every purchase request and its items. */
  async exportToExcel(): Promise<Buffer> {
    const purchaseRequests = await this.purchaseRequestRepository.find({
      relations: PURCHASE_REQUEST_RELATIONS,
      order: { createdAt: 'DESC' },
    });

    return buildGroupedExcelBuffer({
      sheetName: 'Demandes d’achat',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'date', width: 18, numFmt: 'dd/mm/yyyy' },
        { header: 'Statut', key: 'confirmed', width: 14 },
        { header: 'Observation', key: 'observation', width: 28 },
        { header: 'Nb produits', key: 'itemCount', width: 12 },
        { header: 'Produit', key: 'product', width: 32 },
        {
          header: 'Stock souhaité',
          key: 'desiredStock',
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
      groups: purchaseRequests.map((request) => ({
        row: {
          id: request.id,
          date: request.date ? new Date(request.date) : '',
          confirmed: request.confirmed ? 'Confirmée' : 'En attente',
          observation: request.observation ?? '',
          itemCount: request.purchaseRequestItems?.length ?? 0,
          product: '',
          desiredStock: '',
          createdAt: request.createdAt,
          updatedAt: request.updatedAt,
        },
        children: (request.purchaseRequestItems ?? []).map((item) => ({
          id: '',
          date: '',
          confirmed: '',
          observation: '',
          itemCount: '',
          product: item.product?.name ?? '',
          desiredStock: Number(item.desiredStock),
          createdAt: '',
          updatedAt: '',
        })),
      })),
    });
  }

  async create(
    createDto: CreatePurchaseRequestDto,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    if (
      !createDto.purchaseRequestItems ||
      createDto.purchaseRequestItems.length === 0
    ) {
      throw new BadRequestException(
        'La demande d’achat doit contenir au moins un produit',
      );
    }

    for (const item of createDto.purchaseRequestItems) {
      const product = await this.productRepository.findOne({
        where: { id: item.productId },
      });
      if (!product) {
        throw new NotFoundException(
          `Produit avec l'ID ${item.productId} introuvable`,
        );
      }
      if (item.desiredStock <= 0) {
        throw new BadRequestException(
          `Le stock souhaité pour le produit "${product.name}" doit être supérieur à zéro`,
        );
      }
    }

    const requestData: DeepPartial<PurchaseRequest> = {
      date: createDto.date,
      observation: createDto.observation,
      confirmed: false,
      purchaseRequestItems: createDto.purchaseRequestItems.map((item) => ({
        product: { id: item.productId } as any,
        desiredStock: item.desiredStock,
      })),
    };

    const requestEntity = this.purchaseRequestRepository.create(requestData);
    const savedRequest = await this.purchaseRequestRepository.save(requestEntity);

    const requestWithRelations = await this.purchaseRequestRepository.findOne({
      where: { id: savedRequest.id } as FindOptionsWhere<PurchaseRequest>,
      relations: PURCHASE_REQUEST_RELATIONS,
    });

    return successResponse(
      requestWithRelations!,
      'Demande d’achat créée avec succès',
    );
  }

  async findFiltered(listDto: ListPurchaseRequestDto): Promise<
    SuccessResponse<{
      items: PurchaseRequest[];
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

    const where: FindOptionsWhere<PurchaseRequest> = {};

    if (listDto.filters) {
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

      if (listDto.filters.productId) {
        const matchingItems = await this.purchaseRequestItemRepository.find({
          where: {
            product: { id: listDto.filters.productId } as any,
          },
          relations: ['purchaseRequest'],
        });

        const matchingRequestIds = [
          ...new Set(matchingItems.map((item) => item.purchaseRequest.id)),
        ];

        if (matchingRequestIds.length === 0) {
          return successResponse(
            { items: [], total: 0, page, pageSize, lastPage: true },
            'Demandes d’achat récupérées avec succès',
          );
        }

        (where as any).id = In(matchingRequestIds);
      }
    }

    const [items, total] = await this.purchaseRequestRepository.findAndCount({
      where,
      relations: PURCHASE_REQUEST_RELATIONS,
      skip: (page - 1) * pageSize,
      take: pageSize,
      order: { createdAt: 'DESC' },
    });

    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Demandes d’achat récupérées avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<PurchaseRequest>> {
    const requestEntity = await this.purchaseRequestRepository.findOne({
      where: { id } as FindOptionsWhere<PurchaseRequest>,
      relations: PURCHASE_REQUEST_RELATIONS,
    });

    if (!requestEntity) {
      throw new NotFoundException(`Demande d’achat avec l'ID ${id} introuvable`);
    }

    return successResponse(
      requestEntity,
      'Demande d’achat récupérée avec succès',
    );
  }

  async confirm(
    id: number,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<PurchaseRequest>> {
    const requestEntity = await this.purchaseRequestRepository.findOne({
      where: { id } as FindOptionsWhere<PurchaseRequest>,
      relations: PURCHASE_REQUEST_RELATIONS,
    });

    if (!requestEntity) {
      throw new NotFoundException(`Demande d’achat avec l'ID ${id} introuvable`);
    }

    if (requestEntity.confirmed) {
      throw new ConflictException('Cette demande d’achat est déjà confirmée');
    }

    if (
      !requestEntity.purchaseRequestItems ||
      requestEntity.purchaseRequestItems.length === 0
    ) {
      throw new BadRequestException(
        'Impossible de confirmer une demande d’achat sans produits',
      );
    }

    for (const item of requestEntity.purchaseRequestItems) {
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
        await this.documentService.generateDemandeAchatForPurchaseRequest(
          requestEntity,
        );

      requestEntity.demandeAchat = generatedDocument.filename;
    } catch (error) {
      this.logger.error(
        `Échec de la génération du document pour la demande d’achat ${requestEntity.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    requestEntity.confirmed = true;
    const confirmedRequest =
      await this.purchaseRequestRepository.save(requestEntity);

    this.notificationsService
      .create(
        {
          message: `Demande d’achat confirmée le ${new Date(confirmedRequest.date).toLocaleDateString()}`,
          type: NotificationType.PURCHASE_REQUEST_CONFIRMED,
        },
        actorAccountId,
      )
      .catch(() => {});

    return successResponse(
      confirmedRequest,
      'Demande d’achat confirmée avec succès',
    );
  }

  async deny(id: number): Promise<SuccessResponse<null>> {
    const requestEntity = await this.purchaseRequestRepository.findOne({
      where: { id } as FindOptionsWhere<PurchaseRequest>,
      relations: ['purchaseRequestItems'],
    });

    if (!requestEntity) {
      throw new NotFoundException(`Demande d’achat avec l'ID ${id} introuvable`);
    }

    if (requestEntity.confirmed) {
      throw new ConflictException(
        'Impossible de supprimer une demande d’achat déjà confirmée',
      );
    }

    await this.purchaseRequestRepository.remove(requestEntity);
    return successResponse(null, 'Demande d’achat supprimée avec succès');
  }
}
