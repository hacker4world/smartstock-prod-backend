import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { unlink } from 'fs/promises';
import { basename, join } from 'path';
import { Brackets, Repository } from 'typeorm';
import {
  AI_DOCUMENTS_SUBDIR,
  getAiDocumentsDir,
} from '../common/multer/multer.config';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { CreateAiDocumentDto } from './dto/create-ai-document.dto';
import { ListAiDocumentsDto } from './dto/list-ai-documents.dto';
import { UpdateAiDocumentDto } from './dto/update-ai-document.dto';
import { AiDocument } from './entities/ai-document.entity';

@Injectable()
export class AiDocumentsService {
  constructor(
    @InjectRepository(AiDocument)
    private readonly aiDocumentRepository: Repository<AiDocument>,
  ) {}

  async create(
    createAiDocumentDto: CreateAiDocumentDto,
    file: Express.Multer.File,
  ): Promise<SuccessResponse<AiDocument>> {
    const document = this.aiDocumentRepository.create({
      name: createAiDocumentDto.name,
      description: createAiDocumentDto.description,
      filePath: `${AI_DOCUMENTS_SUBDIR}/${file.filename}`,
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    });

    const saved = await this.aiDocumentRepository.save(document);
    return successResponse(saved, 'Document téléversé avec succès');
  }

  async findAll(
    query: ListAiDocumentsDto = {},
  ): Promise<SuccessResponse<AiDocument[]>> {
    const qb = this.aiDocumentRepository
      .createQueryBuilder('document')
      .orderBy('document.createdAt', 'DESC');

    if (query.search) {
      const searchPattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((subQb) => {
          subQb
            .where('document.name LIKE :search', { search: searchPattern })
            .orWhere('document.description LIKE :search', {
              search: searchPattern,
            })
            .orWhere('document.originalName LIKE :search', {
              search: searchPattern,
            });
        }),
      );
    }

    const documents = await qb.getMany();
    return successResponse(documents, 'Documents récupérés avec succès');
  }

  async findOne(id: number): Promise<SuccessResponse<AiDocument>> {
    const document = await this.aiDocumentRepository.findOne({ where: { id } });

    if (!document) {
      throw new NotFoundException(`Document avec l'ID ${id} introuvable`);
    }

    return successResponse(document, 'Document récupéré avec succès');
  }

  async update(
    id: number,
    updateAiDocumentDto: UpdateAiDocumentDto,
    file?: Express.Multer.File,
  ): Promise<SuccessResponse<AiDocument>> {
    const { data: document } = await this.findOne(id);
    const previousFilePath = document.filePath;

    if (updateAiDocumentDto.name !== undefined) {
      document.name = updateAiDocumentDto.name;
    }

    if (updateAiDocumentDto.description !== undefined) {
      document.description = updateAiDocumentDto.description;
    }

    if (file) {
      document.filePath = `${AI_DOCUMENTS_SUBDIR}/${file.filename}`;
      document.originalName = file.originalname;
      document.mimeType = file.mimetype;
      document.size = file.size;
    }

    const updated = await this.aiDocumentRepository.save(document);

    if (file && previousFilePath && previousFilePath !== updated.filePath) {
      await this.deleteStoredFile(previousFilePath);
    }

    return successResponse(updated, 'Document mis à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const { data: document } = await this.findOne(id);
    await this.aiDocumentRepository.remove(document);
    await this.deleteStoredFile(document.filePath);
    return successResponse(null, 'Document supprimé avec succès');
  }

  private async deleteStoredFile(filePath: string): Promise<void> {
    if (!filePath) return;
    // Strip any directory prefix so deletion is strictly confined to ai-documents/.
    const safeFilename = basename(filePath);
    const fullPath = join(getAiDocumentsDir(), safeFilename);
    try {
      await unlink(fullPath);
    } catch (error: unknown) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        throw error;
      }
    }
  }
}
