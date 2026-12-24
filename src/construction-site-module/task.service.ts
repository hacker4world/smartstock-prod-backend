import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Task, TaskStatus } from './entities/task.entity';
import { ConstructionSite } from './entities/construction-site.entity';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskStatusDto } from './dto/update-task-status.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';
import { NotificationsService } from '../notifications-module/notifications.service';
import { NotificationType } from '../notifications-module/enums/notification-type.enum';

@Injectable()
export class TaskService {
  constructor(
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
    @InjectRepository(ConstructionSite)
    private readonly constructionSiteRepository: Repository<ConstructionSite>,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(createTaskDto: CreateTaskDto): Promise<SuccessResponse<Task>> {
    const site = await this.constructionSiteRepository.findOne({
      where: { id: createTaskDto.constructionSiteId },
    });
    if (!site) {
      throw new NotFoundException(
        `Chantier avec l'ID ${createTaskDto.constructionSiteId} introuvable`,
      );
    }

    const task = this.taskRepository.create({
      name: createTaskDto.name,
      description: createTaskDto.description,
      startDate: new Date(createTaskDto.startDate),
      deadline: new Date(createTaskDto.deadline),
      status: TaskStatus.PENDING,
      constructionSiteId: site.id,
      constructionSite: site,
    });
    const savedTask = await this.taskRepository.save(task);
    return successResponse(savedTask, 'Tâche créée avec succès');
  }

  async findAll(): Promise<SuccessResponse<Task[]>> {
    const tasks = await this.taskRepository.find({
      relations: ['constructionSite'],
      order: { deadline: 'ASC' },
    });
    return successResponse(tasks, 'Tâches récupérées avec succès');
  }

  // MOBILE APP ENDPOINT
  // Only protected by authentication (JwtAuthGuard), no role-based
  // permission is required — mirrors /construction-sites/:id/products.
  async findByConstructionSite(
    siteId: number,
  ): Promise<SuccessResponse<Task[]>> {
    const site = await this.constructionSiteRepository.findOne({
      where: { id: siteId },
    });
    if (!site) {
      throw new NotFoundException(
        `Chantier avec l'ID ${siteId} introuvable`,
      );
    }

    const tasks = await this.taskRepository.find({
      where: { constructionSiteId: siteId },
      order: { deadline: 'ASC' },
    });
    return successResponse(tasks, 'Tâches récupérées avec succès');
  }

  async findOne(id: number): Promise<SuccessResponse<Task>> {
    const task = await this.taskRepository.findOne({
      where: { id },
      relations: ['constructionSite'],
    });
    if (!task) {
      throw new NotFoundException(`Tâche avec l'ID ${id} introuvable`);
    }
    return successResponse(task, 'Tâche récupérée avec succès');
  }

  async update(
    id: number,
    updateTaskDto: UpdateTaskDto,
  ): Promise<SuccessResponse<Task>> {
    const task = await this.taskRepository.findOne({
      where: { id },
      relations: ['constructionSite'],
    });
    if (!task) {
      throw new NotFoundException(`Tâche avec l'ID ${id} introuvable`);
    }

    task.name = updateTaskDto.name;
    const updatedTask = await this.taskRepository.save(task);

    return successResponse(updatedTask, 'Tâche mise à jour avec succès');
  }

  async updateStatus(
    id: number,
    updateTaskStatusDto: UpdateTaskStatusDto,
    actorAccountId?: number | null,
  ): Promise<SuccessResponse<Task>> {
    const task = await this.taskRepository.findOne({
      where: { id },
      relations: ['constructionSite'],
    });
    if (!task) {
      throw new NotFoundException(`Tâche avec l'ID ${id} introuvable`);
    }

    const wasCompleted = task.status === TaskStatus.COMPLETED;
    task.status = updateTaskStatusDto.status;
    const updatedTask = await this.taskRepository.save(task);

    if (!wasCompleted && updatedTask.status === TaskStatus.COMPLETED) {
      const siteSuffix = task.constructionSite?.name
        ? ` sur le chantier "${task.constructionSite.name}"`
        : '';
      await this.notificationsService
        .create(
          {
            message: `La tâche "${updatedTask.name}"${siteSuffix} a été marquée comme terminée`,
            type: NotificationType.TASK_COMPLETED,
          },
          actorAccountId,
        )
        .catch(() => {}); // Fire-and-forget — don't fail the status update if notification fails
    }

    return successResponse(updatedTask, 'Statut de la tâche mis à jour avec succès');
  }

  async remove(id: number): Promise<SuccessResponse<null>> {
    const task = await this.taskRepository.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException(`Tâche avec l'ID ${id} introuvable`);
    }
    await this.taskRepository.remove(task);
    return successResponse(null, 'Tâche supprimée avec succès');
  }
}
