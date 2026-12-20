import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, ILike, LessThanOrEqual } from 'typeorm';
import {
  buildExcelBuffer,
  EXCEL_DATE_FORMAT,
  EXCEL_NUMBER_FORMAT,
} from 'src/common/utils/excel-export';
import { Product } from './entities/product.entity';
import { ProductWarehouse } from './entities/product-warehouse.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ListProductDto } from './dto/list-product.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { Unit } from 'src/configuration-module/entities/unit.entity';
import { Category } from 'src/classification-module/entities/category.entity';
import { Tva } from 'src/tva-module/entities/tva.entity';

const RELATIONS = [
  'unit',
  'category',
  'tva',
  'suppliers',
  'warehouseStocks',
  'warehouseStocks.warehouse',
];

@Injectable()
export class ProductService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(ProductWarehouse)
    private readonly productWarehouseRepository: Repository<ProductWarehouse>,
    private readonly configService: ConfigService,
  ) {}

  async create(
    createProductDto: CreateProductDto,
  ): Promise<SuccessResponse<Product>> {
    const warehouseIds = [...new Set(createProductDto.warehouseIds)];
    const product = this.productRepository.create({
      name: createProductDto.name,
      minimumStock: createProductDto.minimumStock,
      stock: 0,
      averagePrice: 0,
      unit: { id: createProductDto.unitId },
      category: { id: createProductDto.categoryId },
      tva: { id: createProductDto.tvaId },
    });
    const savedProduct = await this.productRepository.save(product);

    // Every selected warehouse starts with a zero stock for this product.
    await this.productWarehouseRepository.save(
      warehouseIds.map((warehouseId) =>
        this.productWarehouseRepository.create({
          productId: savedProduct.id,
          warehouseId,
          stock: 0,
        }),
      ),
    );

    // Reload with full relation objects for the frontend
    const createdProduct = await this.findOneEntity(savedProduct.id);
    return successResponse(createdProduct, 'Produit créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<Product[]>> {
    const products = await this.productRepository.find({
      relations: RELATIONS,
      order: { createdAt: 'DESC' },
    });
    return successResponse(products, 'Produits récupérés avec succès');
  }

  /**
   * Builds an .xlsx workbook containing every product: all scalar columns
   * plus the names of the related unit, warehouses (dépôts) and category.
   *
   * MySQL returns decimal columns as strings, so they are cast to numbers
   * before writing: Excel would otherwise treat them as text and refuse to
   * apply numeric formats or aggregations.
   */
  async exportToExcel(): Promise<Buffer> {
    const products = await this.productRepository.find({
      relations: ['unit', 'category', 'warehouseStocks', 'warehouseStocks.warehouse'],
      order: { name: 'ASC' },
    });

    return buildExcelBuffer({
      sheetName: 'Produits',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Nom', key: 'name', width: 34 },
        {
          header: 'Stock',
          key: 'stock',
          width: 14,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        {
          header: 'Stock minimum',
          key: 'minimumStock',
          width: 16,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        {
          header: 'Prix moyen',
          key: 'averagePrice',
          width: 16,
          numFmt: EXCEL_NUMBER_FORMAT,
        },
        { header: 'Unité', key: 'unit', width: 18 },
        { header: 'Dépôt', key: 'warehouse', width: 22 },
        { header: 'Catégorie', key: 'category', width: 22 },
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
      rows: products.map((product) => ({
        id: product.id,
        name: product.name,
        stock: Number(product.stock),
        minimumStock: Number(product.minimumStock),
        averagePrice: Number(product.averagePrice),
        unit: product.unit?.name ?? '',
        warehouse:
          product.warehouseStocks
            ?.map((item) => item.warehouse?.name)
            .filter(Boolean)
            .join(', ') ?? '',
        category: product.category?.name ?? '',
        createdAt: product.createdAt,
        updatedAt: product.updatedAt,
      })),
    });
  }

  /**
   * Lightweight list used to populate select inputs: returns every product's
   * id, name and linked warehouses (with their current stock) so callers such
   * as import creation can let the user target a specific warehouse.
   */
  async findAllOptions(): Promise<
    SuccessResponse<
      {
        id: number;
        name: string;
        warehouseStocks: {
          warehouseId: number;
          stock: number;
          warehouse: { id: number; name: string } | null;
        }[];
      }[]
    >
  > {
    const products = await this.productRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.warehouseStocks', 'warehouseStock')
      .leftJoinAndSelect('warehouseStock.warehouse', 'warehouse')
      .select([
        'product.id',
        'product.name',
        'warehouseStock.warehouseId',
        'warehouseStock.stock',
        'warehouse.id',
        'warehouse.name',
      ])
      .orderBy('product.name', 'ASC')
      .getMany();

    const options = products.map((product) => ({
      id: product.id,
      name: product.name,
      warehouseStocks: (product.warehouseStocks ?? []).map((stock) => ({
        warehouseId: stock.warehouseId,
        stock: Number(stock.stock),
        warehouse: stock.warehouse
          ? { id: stock.warehouse.id, name: stock.warehouse.name }
          : null,
      })),
    }));

    return successResponse(options, 'Produits récupérés avec succès');
  }

  async findFiltered(listProductDto: ListProductDto): Promise<
    SuccessResponse<{
      items: Product[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listProductDto.page ?? 1;
    const pageSize = Math.min(
      listProductDto.pageSize ?? maxPageSize,
      maxPageSize,
    );

    const query = this.productRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.unit', 'unit')
      .leftJoinAndSelect('product.warehouseStocks', 'warehouseStock')
      .leftJoinAndSelect('warehouseStock.warehouse', 'warehouse')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.tva', 'tva')
      .leftJoinAndSelect('product.suppliers', 'suppliers')
      .orderBy('product.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const filters = listProductDto.filters;
    if (filters) {
      if (filters.name) {
        // MySQL has no ILIKE; UPPER keeps the search case-insensitive
        // regardless of the column collation.
        query.andWhere('UPPER(product.name) LIKE UPPER(:name)', {
          name: `%${filters.name}%`,
        });
      }
      if (filters.unitId) {
        query.andWhere('unit.id = :unitId', { unitId: filters.unitId });
      }
      if (filters.categoryId) {
        query.andWhere('category.id = :categoryId', {
          categoryId: filters.categoryId,
        });
      }
      if (filters.warehouseId) {
        query.andWhere(
          'EXISTS (SELECT 1 FROM product_warehouses filtered_pw WHERE filtered_pw.productId = product.id AND filtered_pw.warehouseId = :warehouseId)',
          { warehouseId: filters.warehouseId },
        );
      }
      if (filters.minimumStock !== undefined) {
        query.andWhere('product.stock <= :minimumStock', {
          minimumStock: filters.minimumStock,
        });
      }
      if (filters.averagePrice !== undefined) {
        query.andWhere('product.averagePrice = :averagePrice', {
          averagePrice: filters.averagePrice,
        });
      }
      if (filters.stock !== undefined) {
        query.andWhere('product.stock = :stock', { stock: filters.stock });
      }
      if (filters.stockType === 'limited') {
        query.andWhere('product.stock < product.minimumStock');
      } else if (filters.stockType === 'out_of_stock') {
        query.andWhere('product.stock = 0');
      }
      if (filters.supplierId) {
        query.innerJoin(
          'product.suppliers',
          'filtered_supplier',
          'filtered_supplier.id = :supplierId',
          { supplierId: filters.supplierId },
        );
      }
    }

    const [items, total] = await query.getManyAndCount();
    const lastPage = page * pageSize >= total;

    return successResponse(
      { items, total, page, pageSize, lastPage },
      'Produits récupérés avec succès',
    );
  }

  /**
   * Aggregated product statistics used by the dashboard cards:
   * - totalProducts: every product in the catalog
   * - limitedStockProducts: stock is below the product's own minimum stock
   * - outOfStockProducts: stock is exactly zero
   */
  async findStats(): Promise<
    SuccessResponse<{
      totalProducts: number;
      limitedStockProducts: number;
      outOfStockProducts: number;
    }>
  > {
    const [totalProducts, limitedStockProducts, outOfStockProducts] =
      await Promise.all([
        this.productRepository.count(),
        this.productRepository
          .createQueryBuilder('product')
          .where('product.stock < product.minimumStock')
          .getCount(),
        this.productRepository.count({ where: { stock: 0 } }),
      ]);

    return successResponse(
      { totalProducts, limitedStockProducts, outOfStockProducts },
      'Statistiques des produits récupérées avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<Product>> {
    const product = await this.findOneEntity(id);
    return successResponse(product, 'Produit récupéré avec succès');
  }

  async update(
    id: number,
    updateProductDto: UpdateProductDto,
  ): Promise<SuccessResponse<Product>> {
    const product = await this.findOneEntity(id);

    if (updateProductDto.name !== undefined) {
      product.name = updateProductDto.name;
    }
    if (updateProductDto.minimumStock !== undefined) {
      product.minimumStock = updateProductDto.minimumStock;
    }
    if (updateProductDto.unitId !== undefined) {
      product.unit = { id: updateProductDto.unitId } as Unit;
    }
    if (updateProductDto.categoryId !== undefined) {
      product.category = { id: updateProductDto.categoryId } as Category;
    }
    if (updateProductDto.tvaId !== undefined) {
      product.tva = { id: updateProductDto.tvaId } as Tva;
    }
    if (updateProductDto.warehouseIds !== undefined) {
      const warehouseIds = [...new Set(updateProductDto.warehouseIds)];
      const existing = await this.productWarehouseRepository.find({
        where: { productId: id },
      });
      const existingByWarehouse = new Map(
        existing.map((item) => [Number(item.warehouseId), item]),
      );

      const toRemove = existing.filter(
        (item) => !warehouseIds.includes(Number(item.warehouseId)),
      );
      if (toRemove.length > 0) {
        await this.productWarehouseRepository.remove(toRemove);
      }

      const associations = warehouseIds.map(
        (warehouseId) =>
          existingByWarehouse.get(warehouseId) ??
          this.productWarehouseRepository.create({
            productId: id,
            warehouseId,
            stock: 0,
          }),
      );
      const savedAssociations =
        await this.productWarehouseRepository.save(associations);

      product.warehouseStocks = savedAssociations;
      product.stock = savedAssociations.reduce(
        (total, item) => total + Number(item.stock),
        0,
      );
    }

    await this.productRepository.save(product);

    // Reload with full relation objects for the frontend
    const updatedProduct = await this.findOneEntity(id);
    return successResponse(updatedProduct, 'Produit mis à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const product = await this.findOneEntity(id);
    await this.productRepository.remove(product);
    return successResponse(null, 'Produit supprimé avec succès');
  }

  private async findOneEntity(id: number): Promise<Product> {
    const product = await this.productRepository.findOne({
      where: { id },
      relations: RELATIONS,
    });
    if (!product) {
      throw new NotFoundException(`Produit avec l'ID ${id} introuvable`);
    }
    return product;
  }
}
