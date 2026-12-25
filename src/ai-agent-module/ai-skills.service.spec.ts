import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiSkillsService } from './ai-skills.service';
import { AiSkill } from './entities/ai-skill.entity';

type MockQueryBuilder = {
  orderBy: jest.Mock;
  andWhere: jest.Mock;
  getMany: jest.Mock;
};

describe('AiSkillsService', () => {
  let service: AiSkillsService;
  let repository: jest.Mocked<Repository<AiSkill>>;
  let qb: MockQueryBuilder;

  const baseSkill: AiSkill = {
    id: 1,
    name: 'Analyse de stock',
    description: 'Détecte les ruptures de stock',
    content: '# Instructions\nAnalyser les niveaux de stock.',
    usageCount: 3,
    enabled: true,
    createdAt: new Date('2026-01-01T10:00:00Z'),
    updatedAt: new Date('2026-01-01T10:00:00Z'),
  };

  beforeEach(async () => {
    qb = {
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([baseSkill]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiSkillsService,
        {
          provide: getRepositoryToken(AiSkill),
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

    service = module.get<AiSkillsService>(AiSkillsService);
    repository = module.get(getRepositoryToken(AiSkill));
  });

  it('creates a skill with default usageCount 0 and enabled true', async () => {
    repository.findOne.mockResolvedValue(null);
    repository.create.mockReturnValue({
      ...baseSkill,
      usageCount: 0,
      enabled: true,
    });
    repository.save.mockResolvedValue({
      ...baseSkill,
      usageCount: 0,
      enabled: true,
    });

    const result = await service.create({
      name: baseSkill.name,
      description: baseSkill.description,
      content: baseSkill.content,
    });

    expect(repository.create).toHaveBeenCalledWith({
      name: baseSkill.name,
      description: baseSkill.description,
      content: baseSkill.content,
      usageCount: 0,
      enabled: true,
    });
    expect(result.data.usageCount).toBe(0);
    expect(result.data.enabled).toBe(true);
  });

  it('throws ConflictException when creating a duplicate skill name', async () => {
    repository.findOne.mockResolvedValue(baseSkill);

    await expect(
      service.create({
        name: baseSkill.name,
        description: baseSkill.description,
        content: baseSkill.content,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('lists skills with optional search and enabled filters', async () => {
    const result = await service.findAll({ search: 'stock', enabled: true });

    expect(qb.orderBy).toHaveBeenCalledWith('skill.createdAt', 'DESC');
    expect(qb.andWhere).toHaveBeenCalledTimes(2);
    expect(result.data).toEqual([baseSkill]);
  });

  it('returns one skill or throws NotFoundException', async () => {
    repository.findOne.mockResolvedValueOnce(baseSkill);
    const found = await service.findOne(1);
    expect(found.data).toEqual(baseSkill);

    repository.findOne.mockResolvedValueOnce(null);
    await expect(service.findOne(999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates a skill and rejects conflicting names', async () => {
    repository.findOne
      .mockResolvedValueOnce({ ...baseSkill })
      .mockResolvedValueOnce(null);
    repository.save.mockImplementation(async (skill) => skill as AiSkill);

    const updated = await service.update(1, {
      name: 'Analyse avancée',
      enabled: false,
    });

    expect(updated.data.name).toBe('Analyse avancée');
    expect(updated.data.enabled).toBe(false);

    repository.findOne
      .mockResolvedValueOnce({ ...baseSkill })
      .mockResolvedValueOnce({ ...baseSkill, id: 2, name: 'Conflit' });

    await expect(service.update(1, { name: 'Conflit' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('removes an existing skill', async () => {
    repository.findOne.mockResolvedValue(baseSkill);
    repository.remove.mockResolvedValue(baseSkill);

    const result = await service.remove(1);
    expect(repository.remove).toHaveBeenCalledWith(baseSkill);
    expect(result.data).toBeNull();
  });
});
