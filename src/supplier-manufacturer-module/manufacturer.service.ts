import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, ILike } from 'typeorm';
import { Manufacturer } from './entities/manufacturer.entity';
import { CreateManufacturerDto } from './dto/create-manufacturer.dto';
import { UpdateManufacturerDto } from './dto/update-manufacturer.dto';
import { ListManufacturerDto } from './dto/list-manufacturer.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { Import } from 'src/import-export-module/entities/import.entity';
import {
  buildExcelBuffer,
  EXCEL_DATE_FORMAT,
} from 'src/common/utils/excel-export';
import { normalizeLocation } from '../common/utils/location.util';

@Injectable()
export class ManufacturerService {
  constructor(
    @InjectRepository(Manufacturer)
    private readonly manufacturerRepository: Repository<Manufacturer>,
    @InjectRepository(Import)
    private readonly importRepository: Repository<Import>,
    private readonly configService: ConfigService,
  ) {}

  async create(
    createManufacturerDto: CreateManufacturerDto,
  ): Promise<SuccessResponse<Manufacturer>> {
    const location = normalizeLocation(createManufacturerDto);
    const manufacturer = this.manufacturerRepository.create({
      ...createManufacturerDto,
      ...location,
    });
    const savedManufacturer =
      await this.manufacturerRepository.save(manufacturer);
    return successResponse(savedManufacturer, 'Fabricant créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<Manufacturer[]>> {
    const manufacturers = await this.manufacturerRepository.find({
      order: { createdAt: 'DESC' },
    });
    return successResponse(manufacturers, 'Fabricants récupérés avec succès');
  }

  /** Builds an .xlsx workbook containing every manufacturer. */
  async exportToExcel(): Promise<Buffer> {
    const manufacturers = await this.manufacturerRepository.find({
      order: { name: 'ASC' },
    });

    return buildExcelBuffer({
      sheetName: 'Fabricants',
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
      rows: manufacturers.map((manufacturer) => ({
        id: manufacturer.id,
        name: manufacturer.name,
        contact: manufacturer.contact ?? '',
        address: manufacturer.address ?? '',
        createdAt: manufacturer.createdAt,
        updatedAt: manufacturer.updatedAt,
      })),
    });
  }

  /**
   * Lightweight list used to populate select inputs: returns every
   * manufacturer's id and name only, without pagination and without loading
   * any relationship.
   *
   * Columns are aliased explicitly (`AS id` / `AS name`) because
   * `getRawMany()` otherwise prefixes every key with the alias of the table
   * (`manufacturer_id`, `manufacturer_name`), which the frontend does not
   * expect.
   */
  async findAllOptions(): Promise<
    SuccessResponse<{ id: number; name: string }[]>
  > {
    const manufacturers = await this.manufacturerRepository
      .createQueryBuilder('manufacturer')
      .select(['manufacturer.id AS id', 'manufacturer.name AS name'])
      .orderBy('manufacturer.name', 'ASC')
      .getRawMany();

    return successResponse(manufacturers, 'Fabricants récupérés avec succès');
  }

  async findFiltered(listManufacturerDto: ListManufacturerDto): Promise<
    SuccessResponse<{
      items: Manufacturer[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = listManufacturerDto.page ?? 1;
    let pageSize = listManufacturerDto.pageSize ?? maxPageSize;

    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }

    const where: any[] = [{}];

    if (listManufacturerDto.filters) {
      const filterConditions: any = {};
      if (listManufacturerDto.filters.name) {
        filterConditions.name = ILike(`%${listManufacturerDto.filters.name}%`);
      }
      if (listManufacturerDto.filters.contact) {
        filterConditions.contact = ILike(
          `%${listManufacturerDto.filters.contact}%`,
        );
      }
      if (listManufacturerDto.filters.address) {
        filterConditions.address = ILike(
          `%${listManufacturerDto.filters.address}%`,
        );
      }
      where[0] = filterConditions;
    }

    const [items, total] = await this.manufacturerRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const lastPage = page * pageSize >= total; // <-- NEW

    return successResponse(
      { items, total, page, pageSize, lastPage }, // <-- CHANGED: added lastPage
      'Fabricants récupérés avec succès',
    );
  }

  async findOne(id: number): Promise<SuccessResponse<Manufacturer>> {
    const manufacturer = await this.manufacturerRepository.findOne({
      where: { id },
    });
    if (!manufacturer) {
      throw new NotFoundException(`Fabricant avec l'ID ${id} introuvable`);
    }
    return successResponse(manufacturer, 'Fabricant récupéré avec succès');
  }

  async update(
    id: number,
    updateManufacturerDto: UpdateManufacturerDto,
  ): Promise<SuccessResponse<Manufacturer>> {
    const manufacturer = await this.findOne(id);
    const location = normalizeLocation(
      updateManufacturerDto,
      manufacturer.data,
    );
    Object.assign(manufacturer.data, updateManufacturerDto, location);
    const updatedManufacturer = await this.manufacturerRepository.save(
      manufacturer.data,
    );
    return successResponse(
      updatedManufacturer,
      'Fabricant mis à jour avec succès',
    );
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const manufacturer = await this.findOne(id);
    await this.manufacturerRepository.remove(manufacturer.data);
    return successResponse(null, 'Fabricant supprimé avec succès');
  }

  async getStats(id: number): Promise<
    SuccessResponse<{
      importCount: number;
    }>
  > {
    // Verify manufacturer exists
    await this.findOne(id);

    const importCount = await this.importRepository.count({
      where: { manufacturer: { id } },
    });

    return successResponse(
      { importCount },
      'Statistiques récupérées avec succès',
    );
  }
}
