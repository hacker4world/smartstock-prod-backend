import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Warehouse } from './entities/warehouse.entity';
import { CreateWarehouseDto } from './dto/create-warehouse.dto';
import { UpdateWarehouseDto } from './dto/update-warehouse.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import {
  buildExcelBuffer,
  EXCEL_DATE_FORMAT,
} from 'src/common/utils/excel-export';
import { normalizeLocation } from '../common/utils/location.util';

@Injectable()
export class WarehouseService {
  constructor(
    @InjectRepository(Warehouse)
    private readonly warehouseRepository: Repository<Warehouse>,
  ) {}

  async create(
    createWarehouseDto: CreateWarehouseDto,
  ): Promise<SuccessResponse<Warehouse>> {
    const location = normalizeLocation(createWarehouseDto);
    const warehouse = this.warehouseRepository.create({
      ...createWarehouseDto,
      ...location,
    });
    const savedWarehouse = await this.warehouseRepository.save(warehouse);
    return successResponse(savedWarehouse, 'Entrepôt créé avec succès');
  }

  async findAll(): Promise<SuccessResponse<Warehouse[]>> {
    const warehouses = await this.warehouseRepository.find({
      order: { createdAt: 'DESC' },
    });
    return successResponse(warehouses, 'Entrepôts récupérés avec succès');
  }

  /** Builds an .xlsx workbook containing every warehouse (dépôt). */
  async exportToExcel(): Promise<Buffer> {
    const warehouses = await this.warehouseRepository.find({
      order: { name: 'ASC' },
    });

    return buildExcelBuffer({
      sheetName: 'Dépôts',
      columns: [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Nom', key: 'name', width: 34 },
        { header: 'Adresse', key: 'address', width: 44 },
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
      rows: warehouses.map((warehouse) => ({
        id: warehouse.id,
        name: warehouse.name,
        address: warehouse.address ?? '',
        createdAt: warehouse.createdAt,
        updatedAt: warehouse.updatedAt,
      })),
    });
  }

  async findOne(id: number): Promise<SuccessResponse<Warehouse>> {
    const warehouse = await this.warehouseRepository.findOne({ where: { id } });
    if (!warehouse) {
      throw new NotFoundException(`Entrepôt avec l'ID ${id} introuvable`);
    }
    return successResponse(warehouse, 'Entrepôt récupéré avec succès');
  }

  async update(
    id: number,
    updateWarehouseDto: UpdateWarehouseDto,
  ): Promise<SuccessResponse<Warehouse>> {
    const warehouse = await this.findOne(id);
    const location = normalizeLocation(updateWarehouseDto, warehouse.data);
    Object.assign(warehouse.data, updateWarehouseDto, location);
    const updatedWarehouse = await this.warehouseRepository.save(
      warehouse.data,
    );
    return successResponse(updatedWarehouse, 'Entrepôt mis à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const warehouse = await this.findOne(id);
    await this.warehouseRepository.remove(warehouse.data);
    return successResponse(null, 'Entrepôt supprimé avec succès');
  }
}
