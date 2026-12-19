import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, ILike } from 'typeorm';
import { Supplier } from './entities/supplier.entity';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { ListSupplierDto } from './dto/list-supplier.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { Product } from 'src/product-module/entities/product.entity';
import { Import } from 'src/import-export-module/entities/import.entity';
import {
  buildExcelBuffer,
  EXCEL_DATE_FORMAT,
} from 'src/common/utils/excel-export';
import { normalizeLocation } from '../common/utils/location.util';

@Injectable()
export class SupplierService {
  constructor(
    @InjectRepository(Supplier)
    private readonly supplierRepository: Repository<Supplier>,
    private readonly configService: ConfigService,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Import)
    private readonly importRepository: Repository<Import>,
  ) {}

  async create(
    createSupplierDto: CreateSupplierDto,
  ): Promise<SuccessResponse<Supplier>> {
    const location = normalizeLocation(createSupplierDto);
    const supplier = this.supplierRepository.create({
      ...createSupplierDto,
      ...location,
    });
    const savedSupplier = await this.supplierRepository.save(supplier);
    return successResponse(savedSupplier, 'Fournisseur créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<Supplier[]>> {
    const suppliers = await this.supplierRepository.find({
      order: { createdAt: 'DESC' },
    });
    return successResponse(suppliers, 'Fournisseurs récupérés avec succès');
  }

  /** Builds an .xlsx workbook containing every supplier. */
  async exportToExcel(): Promise<Buffer> {
    const suppliers = await this.supplierRepository.find({
      order: { name: 'ASC' },
    });

    return buildExcelBuffer({
      sheetName: 'Fournisseurs',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Nom', key: 'name', width: 34 },
        { header: 'Contact', key: 'contact', width: 28 },
        { header: 'Adresse', key: 'address', width: 34 },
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
      rows: suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        contact: supplier.contact ?? '',
        address: supplier.address ?? '',
        createdAt: supplier.createdAt,
        updatedAt: supplier.updatedAt,
      })),
    });
  }

  /**
   * Lightweight list used to populate select inputs: returns every supplier's
   * id and name only, without pagination and without loading any relationship.
   *
   * Columns are aliased explicitly (`AS id` / `AS name`) because
   * `getRawMany()` otherwise prefixes every key with the alias of the table
   * (`supplier_id`, `supplier_name`), which the frontend does not expect.
   */
  async findAllOptions(): Promise<
    SuccessResponse<{ id: number; name: string }[]>
  > {
    const suppliers = await this.supplierRepository
      .createQueryBuilder('supplier')
      .select(['supplier.id AS id', 'supplier.name AS name'])
      .orderBy('supplier.name', 'ASC')
      .getRawMany();

    return successResponse(suppliers, 'Fournisseurs récupérés avec succès');
  }

  async findFiltered(listSupplierDto: ListSupplierDto): Promise<
    SuccessResponse<{
      items: Supplier[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listSupplierDto.page ?? 1;
    let pageSize = listSupplierDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: any[] = [{}];

    if (listSupplierDto.filters) {
      const filterConditions: any = {};
      if (listSupplierDto.filters.name) {
        filterConditions.name = ILike(`%${listSupplierDto.filters.name}%`);
      }
      if (listSupplierDto.filters.contact) {
        filterConditions.contact = ILike(
          `%${listSupplierDto.filters.contact}%`,
        );
      }
      where[0] = filterConditions;
    }

    const [items, total] = await this.supplierRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const lastPage = page * pageSize >= total; // <-- NEW

    return successResponse(
      { items, total, page, pageSize, lastPage }, // <-- CHANGED: added lastPage
      'Fournisseurs récupérés avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<Supplier>> {
    const supplier = await this.supplierRepository.findOne({ where: { id } });
    if (!supplier) {
      throw new NotFoundException(`Fournisseur avec l'ID ${id} introuvable`);
    }
    return successResponse(supplier, 'Fournisseur récupéré avec succès');
  }

  async update(
    id: number,
    updateSupplierDto: UpdateSupplierDto,
  ): Promise<SuccessResponse<Supplier>> {
    const supplier = await this.findOne(id);
    const location = normalizeLocation(updateSupplierDto, supplier.data);
    Object.assign(supplier.data, updateSupplierDto, location);
    const updatedSupplier = await this.supplierRepository.save(supplier.data);
    return successResponse(
      updatedSupplier,
      'Fournisseur mis à jour avec succès',
    );
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const supplier = await this.findOne(id);
    await this.supplierRepository.remove(supplier.data);
    return successResponse(null, 'Fournisseur supprimé avec succès');
  }

  async getStats(id: number): Promise<
    SuccessResponse<{
      productCount: number;
      importCount: number;
    }>
  > {
    // Verify supplier exists
    await this.findOne(id);

    const productCount = await this.productRepository
      .createQueryBuilder('product')
      .innerJoin('product.suppliers', 'supplier', 'supplier.id = :supplierId', {
        supplierId: id,
      })
      .getCount();

    const importCount = await this.importRepository.count({
      where: { supplier: { id } },
    });

    return successResponse(
      { productCount, importCount },
      'Statistiques récupérées avec succès',
    );
  }
}
