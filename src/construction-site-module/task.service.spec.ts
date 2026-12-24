import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskService } from './task.service';
import { Task, TaskStatus } from './entities/task.entity';
import { ConstructionSite } from './entities/construction-site.entity';
import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';

describe('TaskService', () => {
  let service: TaskService;
  let taskRepository: jest.Mocked<Repository<Task>>;
  let constructionSiteRepository: jest.Mocked<Repository<ConstructionSite>>;
  let notificationsService: { create: jest.Mock };

  beforeEach(async () => {
    notificationsService = {
      create: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TaskService,
        {
          provide: getRepositoryToken(Task),
          useValue: { find: jest.fn(), findOne: jest.fn(), create: jest.fn(), save: jest.fn(), remove: jest.fn() },
        },
        {
          provide: getRepositoryToken(ConstructionSite),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: NotificationsService,
          useValue: notificationsService,
        },
      ],
    }).compile();

    service = module.get<TaskService>(TaskService);
    taskRepository = module.get(getRepositoryToken(Task));
    constructionSiteRepository = module.get(getRepositoryToken(ConstructionSite));
  });

  describe('findByConstructionSite', () => {
    it('throws when the site does not exist', async () => {
      constructionSiteRepository.findOne.mockResolvedValue(null);

      await expect(service.findByConstructionSite(9999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns only the tasks of the requested site, ordered by end date ASC', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);

      const tasks: Partial<Task>[] = [
        { id: 2, name: 'Cloisons', constructionSiteId: 1 },
        { id: 1, name: 'Gros œuvre', constructionSiteId: 1 },
      ];
      taskRepository.find.mockResolvedValue(tasks as Task[]);

      const result = await service.findByConstructionSite(1);

      expect(result.data).toHaveLength(2);
      expect(taskRepository.find).toHaveBeenCalledWith({
        where: { constructionSiteId: 1 },
        order: { deadline: 'ASC' },
      });
    });

    it('returns an empty list when the site has no tasks', async () => {
      constructionSiteRepository.findOne.mockResolvedValue({
        id: 1,
      } as ConstructionSite);
      taskRepository.find.mockResolvedValue([]);

      const result = await service.findByConstructionSite(1);

      expect(result.data).toEqual([]);
    });
  });

  describe('update', () => {
    it('updates and returns the task with the new name', async () => {
      const task = {
        id: 1,
        name: 'Ancien nom',
        status: TaskStatus.PENDING,
      } as Task;
      taskRepository.findOne.mockResolvedValue(task);
      taskRepository.save.mockResolvedValue({
        ...task,
        name: 'Nouveau nom',
      } as Task);

      const result = await service.update(1, { name: 'Nouveau nom' });

      expect(result.data.name).toBe('Nouveau nom');
      expect(taskRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1, name: 'Nouveau nom' }),
      );
    });

    it('throws when the task does not exist', async () => {
      taskRepository.findOne.mockResolvedValue(null);

      await expect(service.update(99, { name: 'Nom' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updateStatus', () => {
    it('updates and returns the task with the new status', async () => {
      const task = { id: 1, status: TaskStatus.PENDING } as Task;
      taskRepository.findOne.mockResolvedValue(task);
      taskRepository.save.mockResolvedValue({
        ...task,
        status: TaskStatus.IN_PROGRESS,
      } as Task);

      const result = await service.updateStatus(1, {
        status: TaskStatus.IN_PROGRESS,
      });

      expect(result.data.status).toBe(TaskStatus.IN_PROGRESS);
      expect(notificationsService.create).not.toHaveBeenCalled();
    });

    it('creates a task-completed notification when transitioning to completed', async () => {
      const task = {
        id: 1,
        name: 'Gros œuvre',
        status: TaskStatus.IN_PROGRESS,
        constructionSite: { id: 10, name: 'Chantier Nord' } as ConstructionSite,
      } as Task;
      taskRepository.findOne.mockResolvedValue(task);
      taskRepository.save.mockResolvedValue({
        ...task,
        status: TaskStatus.COMPLETED,
      } as Task);

      const result = await service.updateStatus(
        1,
        {
          status: TaskStatus.COMPLETED,
        },
        42,
      );

      expect(result.data.status).toBe(TaskStatus.COMPLETED);
      expect(notificationsService.create).toHaveBeenCalledWith(
        {
          message:
            'La tâche "Gros œuvre" sur le chantier "Chantier Nord" a été marquée comme terminée',
          type: NotificationType.TASK_COMPLETED,
        },
        42,
      );
    });

    it('does not send a duplicate notification if the task was already completed', async () => {
      const task = {
        id: 1,
        name: 'Gros œuvre',
        status: TaskStatus.COMPLETED,
      } as Task;
      taskRepository.findOne.mockResolvedValue(task);
      taskRepository.save.mockResolvedValue(task);

      await service.updateStatus(1, { status: TaskStatus.COMPLETED });

      expect(notificationsService.create).not.toHaveBeenCalled();
    });

    it('throws when the task does not exist', async () => {
      taskRepository.findOne.mockResolvedValue(null);

      await expect(
        service.updateStatus(99, { status: TaskStatus.COMPLETED }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
