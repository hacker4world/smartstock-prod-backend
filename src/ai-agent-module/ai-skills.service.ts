import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { CreateAiSkillDto } from './dto/create-ai-skill.dto';
import { ListAiSkillsDto } from './dto/list-ai-skills.dto';
import { UpdateAiSkillDto } from './dto/update-ai-skill.dto';
import { AiSkill } from './entities/ai-skill.entity';

@Injectable()
export class AiSkillsService {
  constructor(
    @InjectRepository(AiSkill)
    private readonly aiSkillRepository: Repository<AiSkill>,
  ) {}

  async create(
    createAiSkillDto: CreateAiSkillDto,
  ): Promise<SuccessResponse<AiSkill>> {
    const existing = await this.aiSkillRepository.findOne({
      where: { name: createAiSkillDto.name },
    });

    if (existing) {
      throw new ConflictException(
        `Une compétence avec le nom "${createAiSkillDto.name}" existe déjà`,
      );
    }

    const skill = this.aiSkillRepository.create({
      name: createAiSkillDto.name,
      description: createAiSkillDto.description,
      content: createAiSkillDto.content,
      usageCount: 0,
      enabled: createAiSkillDto.enabled ?? true,
    });

    const savedSkill = await this.aiSkillRepository.save(skill);
    return successResponse(savedSkill, 'Compétence créée avec succès');
  }

  async findAll(
    query: ListAiSkillsDto = {},
  ): Promise<SuccessResponse<AiSkill[]>> {
    const qb = this.aiSkillRepository
      .createQueryBuilder('skill')
      .orderBy('skill.createdAt', 'DESC');

    if (query.search) {
      const searchPattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((subQb) => {
          subQb
            .where('skill.name LIKE :search', { search: searchPattern })
            .orWhere('skill.description LIKE :search', {
              search: searchPattern,
            });
        }),
      );
    }

    if (typeof query.enabled === 'boolean') {
      qb.andWhere('skill.enabled = :enabled', { enabled: query.enabled });
    }

    const skills = await qb.getMany();
    return successResponse(skills, 'Compétences récupérées avec succès');
  }

  async findOne(id: number): Promise<SuccessResponse<AiSkill>> {
    const skill = await this.aiSkillRepository.findOne({ where: { id } });

    if (!skill) {
      throw new NotFoundException(`Compétence avec l'ID ${id} introuvable`);
    }

    return successResponse(skill, 'Compétence récupérée avec succès');
  }

  async update(
    id: number,
    updateAiSkillDto: UpdateAiSkillDto,
  ): Promise<SuccessResponse<AiSkill>> {
    const { data: skill } = await this.findOne(id);

    if (
      updateAiSkillDto.name !== undefined &&
      updateAiSkillDto.name !== skill.name
    ) {
      const existing = await this.aiSkillRepository.findOne({
        where: { name: updateAiSkillDto.name },
      });

      if (existing && existing.id !== id) {
        throw new ConflictException(
          `Une compétence avec le nom "${updateAiSkillDto.name}" existe déjà`,
        );
      }
      skill.name = updateAiSkillDto.name;
    }

    if (updateAiSkillDto.description !== undefined) {
      skill.description = updateAiSkillDto.description;
    }

    if (updateAiSkillDto.content !== undefined) {
      skill.content = updateAiSkillDto.content;
    }

    if (updateAiSkillDto.enabled !== undefined) {
      skill.enabled = updateAiSkillDto.enabled;
    }

    const updatedSkill = await this.aiSkillRepository.save(skill);
    return successResponse(updatedSkill, 'Compétence mise à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const { data: skill } = await this.findOne(id);
    await this.aiSkillRepository.remove(skill);
    return successResponse(null, 'Compétence supprimée avec succès');
  }
}
