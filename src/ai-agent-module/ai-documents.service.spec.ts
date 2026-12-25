import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { unlink } from 'fs/promises';
import { Repository } from 'typeorm';
import { AiDocumentsService } from './ai-documents.service';
import { AiDocument } from './entities/ai-document.entity';

jest.mock('fs/promises', () => ({
  unlink: jest.fn().mockResolvedValue(undefined),
}));

type MockQueryBuilder = {
  orderBy: jest.Mock;
  andWhere: jest.Mock;
  getMany: jest.Mock;
};

describe('AiDocumentsService', () => {
  let service: AiDocumentsService;
  let repository: jest.Mocked<Repository<AiDocument>>;
  let qb: MockQueryBuilder;

  const baseDocument: AiDocument = {
    id: 1,
    name: 'Procédure inventaire',
    description: 'Guide complet pour les inventaires annuels',
    filePath: 'ai-documents/12345.pdf',
    originalName: 'procedure.pdf',
    mimeType: 'application/pdf',
    size: 102400,
    createdAt: new Date('2026-01-01T10:00:00Z'),
    updatedAt: new Date('2026-01-01T10:00:00Z'),
  };

  const mockFile = {
    filename: '12345.pdf',
    originalname: 'procedure.pdf',
    mimetype: 'application/pdf',
    size: 102400,
  } as Express.Multer.File;

  beforeEach(async () => {
    jest.clearAllMocks();
    qb = {
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([baseDocument]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiDocumentsService,
        {
          provide: getRepositoryToken(AiDocument),
          useValue: {
            findOne: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            remove: jest.fn(),
            createQueryBuilder: jest.fn().mockReturnValue(qb),
          },
        },
      ],
    }).compile();

    service = module.get<AiDocumentsService>(AiDocumentsService);
    repository = module.get(getRepositoryToken(AiDocument));
  });

  it('creates a document record from uploaded multer file metadata', async () => {
    repository.create.mockReturnValue(baseDocument);
    repository.save.mockResolvedValue(baseDocument);

    const result = await service.create(
      { name: baseDocument.name, description: baseDocument.description },
      mockFile,
    );

    expect(repository.create).toHaveBeenCalledWith({
      name: baseDocument.name,
      description: baseDocument.description,
      filePath: 'ai-documents/12345.pdf',
      originalName: 'procedure.pdf',
      mimeType: 'application/pdf',
      size: 102400,
    });
    expect(result.data).toEqual(baseDocument);
  });

  it('lists documents with optional search filter', async () => {
    const result = await service.findAll({ search: 'inventaire' });

    expect(qb.orderBy).toHaveBeenCalledWith('document.createdAt', 'DESC');
    expect(qb.andWhere).toHaveBeenCalledTimes(1);
    expect(result.data).toEqual([baseDocument]);
  });

  it('returns one document or throws NotFoundException', async () => {
    repository.findOne.mockResolvedValueOnce(baseDocument);
    const found = await service.findOne(1);
    expect(found.data).toEqual(baseDocument);

    repository.findOne.mockResolvedValueOnce(null);
    await expect(service.findOne(999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates metadata and replaces the previous stored file when provided', async () => {
    repository.findOne.mockResolvedValue({ ...baseDocument });
    repository.save.mockImplementation(async (doc) => doc as AiDocument);

    const replacementFile = {
      filename: '99999.pdf',
      originalname: 'procedure-v2.pdf',
      mimetype: 'application/pdf',
      size: 204800,
    } as Express.Multer.File;

    const updated = await service.update(
      1,
      { name: 'Procédure inventaire v2' },
      replacementFile,
    );

    expect(updated.data.name).toBe('Procédure inventaire v2');
    expect(updated.data.filePath).toBe('ai-documents/99999.pdf');
    expect(unlink).toHaveBeenCalledTimes(1);
  });

  it('removes a document record and deletes the stored file', async () => {
    repository.findOne.mockResolvedValue(baseDocument);
    repository.remove.mockResolvedValue(baseDocument);

    const result = await service.remove(1);

    expect(repository.remove).toHaveBeenCalledWith(baseDocument);
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(result.data).toBeNull();
  });
});
