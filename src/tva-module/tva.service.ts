import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tva } from './entities/tva.entity';
import { CreateTvaDto } from './dto/create-tva.dto';
import { UpdateTvaDto } from './dto/update-tva.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';

@Injectable()
export class TvaService {
  constructor(
    @InjectRepository(Tva)
    private readonly tvaRepository: Repository<Tva>,
  ) {}

  async create(createTvaDto: CreateTvaDto): Promise<SuccessResponse<Tva>> {
    const tva = this.tvaRepository.create(createTvaDto);
    const savedTva = await this.tvaRepository.save(tva);
    return successResponse(savedTva, 'TVA créée avec succès');
  }

  async findAll(): Promise<SuccessResponse<Tva[]>> {
    const tvas = await this.tvaRepository.find({
      order: { id: 'ASC' },
    });
    return successResponse(tvas, 'TVA récupérées avec succès');
  }

  async findOne(id: number): Promise<SuccessResponse<Tva>> {
    const tva = await this.tvaRepository.findOne({ where: { id } });
    if (!tva) {
      throw new NotFoundException(`TVA avec l'ID ${id} introuvable`);
    }
    return successResponse(tva, 'TVA récupérée avec succès');
  }

  async update(
    id: number,
    updateTvaDto: UpdateTvaDto,
  ): Promise<SuccessResponse<Tva>> {
    const { data: tva } = await this.findOne(id);
    Object.assign(tva, updateTvaDto);
    const updatedTva = await this.tvaRepository.save(tva);
    return successResponse(updatedTva, 'TVA mise à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const { data: tva } = await this.findOne(id);
    await this.tvaRepository.remove(tva);
    return successResponse(null, 'TVA supprimée avec succès');
  }
}
