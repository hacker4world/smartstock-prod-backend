import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ConstructionSite,
  ConstructionSiteStatus,
} from '../../../construction-site-module/entities/construction-site.entity';
import { Task, TaskStatus } from '../../../construction-site-module/entities/task.entity';
import { CustomEvent } from '../../../events-module/entity/event.entity';
import { Notification } from '../../../notifications-module/entities/notification.entity';
import { NotificationSeen } from '../../../notifications-module/entities/notification-seen.entity';
import { UserNotification } from '../../../notifications-module/entities/user-notification.entity';
import { Export } from '../../../import-export-module/entities/export.entity';
import { ProductRequest } from '../../../request-return-module/entities/request.entity';
import { Return } from '../../../request-return-module/entities/return.entity';
import {
  round2,
  toBoolean,
  toDateOnly,
  toIsoDateTime,
  toNumber,
} from '../tools/ai-helpers';
import { AgentToolError } from '../tools/ai-tool.types';
import type {
  ListRecordsInput,
  ListRecordsResult,
  RecordEntity,
} from './query.types';

const SITE_STATUSES = new Set<string>(
  Object.values(ConstructionSiteStatus),
);
const TASK_STATUSES = new Set<string>(Object.values(TaskStatus));

function assertDateRange(dateFrom?: string, dateTo?: string): void {
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new AgentToolError(
      'INVALID_INPUT',
      'dateFrom must be earlier than or equal to dateTo.',
    );
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Read-only queries for field operations and platform activity:
 * construction sites, tasks, calendar events and notifications.
 *
 * Construction-site managers are account records and are never selected or
 * returned. Notification actor ids and recipient account ids are also never
 * exposed (only aggregate seen/recipient counts are provided).
 */
@Injectable()
export class FieldQueryService {
  constructor(private readonly dataSource: DataSource) {}

  async list(input: ListRecordsInput): Promise<ListRecordsResult> {
    switch (input.entity) {
      case 'construction_sites':
        return this.listConstructionSites(input);
      case 'tasks':
        return this.listTasks(input);
      case 'events':
        return this.listEvents(input);
      case 'notifications':
        return this.listNotifications(input);
      default:
        throw new AgentToolError(
          'INVALID_INPUT',
          `Entity "${input.entity}" is not handled by field queries.`,
        );
    }
  }

  async get(entity: RecordEntity, id: number): Promise<unknown> {
    switch (entity) {
      case 'construction_sites':
        return this.getConstructionSite(id);
      case 'tasks':
        return this.getTask(id);
      case 'events':
        return this.getEvent(id);
      case 'notifications':
        return this.getNotification(id);
      default:
        throw new AgentToolError(
          'INVALID_INPUT',
          `Entity "${entity}" is not handled by field queries.`,
        );
    }
  }

  private result(
    entity: RecordEntity,
    total: number,
    items: unknown[],
    input: ListRecordsInput,
    extra?: { note?: string },
  ): ListRecordsResult {
    return {
      entity,
      total,
      returned: items.length,
      hasMore: input.offset + items.length < total,
      limit: input.limit,
      offset: input.offset,
      ...(extra?.note ? { note: extra.note } : {}),
      items,
    };
  }

  private async countTotal(qb: any, alias: string): Promise<number> {
    const row = await qb
      .clone()
      .select(`COUNT(DISTINCT ${alias}.id)`, 'total')
      .getRawOne();
    return toNumber(row?.total);
  }

  // ---------------------------------------------------------------------------
  // Construction sites
  // ---------------------------------------------------------------------------

  private async listConstructionSites(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    if (input.status && !SITE_STATUSES.has(input.status)) {
      throw new AgentToolError(
        'INVALID_INPUT',
        `Invalid construction site status "${input.status}". Allowed: not_started, in_progress, completed.`,
      );
    }
    const today = todayIso();
    const base = this.dataSource
      .getRepository(ConstructionSite)
      .createQueryBuilder('site');

    if (input.search) {
      base.andWhere(
        "LOWER(site.name) LIKE :search OR LOWER(COALESCE(site.address, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.status) {
      base.andWhere('site.status = :status', { status: input.status });
    }

    const total = await this.countTotal(base, 'site');
    const rows = await base
      .clone()
      .select('site.id', 'id')
      .addSelect('site.name', 'name')
      .addSelect('site.address', 'address')
      .addSelect('site.locationType', 'locationType')
      .addSelect('site.lat', 'lat')
      .addSelect('site.long', 'long')
      .addSelect('site.status', 'status')
      .addSelect('site.createdAt', 'createdAt')
      .addSelect('site.updatedAt', 'updatedAt')
      .addSelect(
        '(SELECT COUNT(*) FROM tasks ft WHERE ft.constructionSiteId = site.id OR ft.construction_site_id = site.id)',
        'taskCount',
      )
      .addSelect(
        `(SELECT COUNT(*) FROM tasks ft WHERE (ft.constructionSiteId = site.id OR ft.construction_site_id = site.id) AND ft.status != 'completed' AND ft.deadline < :today)`,
        'overdueTaskCount',
      )
      .addSelect(
        "(SELECT COUNT(*) FROM tasks ft WHERE (ft.constructionSiteId = site.id OR ft.construction_site_id = site.id) AND ft.status = 'completed')",
        'completedTaskCount',
      )
      .setParameter('today', today)
      .orderBy('site.name', 'ASC')
      .addOrderBy('site.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      name: row.name,
      address: row.address ?? null,
      locationType: row.locationType ?? null,
      lat: nullableNumber(row.lat),
      long: nullableNumber(row.long),
      status: row.status,
      taskCount: toNumber(row.taskCount),
      completedTaskCount: toNumber(row.completedTaskCount),
      overdueTaskCount: toNumber(row.overdueTaskCount),
      createdAt: toIsoDateTime(row.createdAt),
      updatedAt: toIsoDateTime(row.updatedAt),
    }));

    return this.result('construction_sites', total, items, input);
  }

  private async getConstructionSite(id: number) {
    const site = await this.dataSource
      .getRepository(ConstructionSite)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!site) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Construction site with id ${id} was not found.`,
        'Use list_records with entity "construction_sites" to find valid site ids.',
      );
    }

    const today = todayIso();

    const [taskRows, requestRows, returnRows, exportRows] = await Promise.all([
      this.dataSource
        .getRepository(Task)
        .createQueryBuilder('task')
        .leftJoin('task.constructionSite', 'site')
        .where('task.constructionSiteId = :id OR site.id = :id', { id })
        .select('task.id', 'id')
        .addSelect('task.name', 'name')
        .addSelect('task.description', 'description')
        .addSelect('task.startDate', 'startDate')
        .addSelect('task.deadline', 'deadline')
        .addSelect('task.status', 'status')
        .addSelect('task.constructionSiteId', 'constructionSiteId')
        .addSelect('task.createdAt', 'createdAt')
        .orderBy('task.deadline', 'ASC')
        .addOrderBy('task.id', 'ASC')
        .getRawMany(),
      this.dataSource
        .getRepository(ProductRequest)
        .createQueryBuilder('req')
        .leftJoin('req.constructionSite', 'site')
        .where('site.id = :id', { id })
        .select('req.id', 'id')
        .addSelect('req.date', 'date')
        .addSelect('req.observation', 'observation')
        .addSelect('req.confirmed', 'confirmed')
        .addSelect('req.ficheExpedition', 'ficheExpedition')
        .addSelect(
          '(SELECT COUNT(*) FROM request_items fri WHERE fri.exportId = req.id)',
          'itemCount',
        )
        .addSelect(
          '(SELECT COALESCE(SUM(fri.requestedStock), 0) FROM request_items fri WHERE fri.exportId = req.id)',
          'totalRequestedQuantity',
        )
        .orderBy('req.date', 'DESC')
        .addOrderBy('req.id', 'DESC')
        .getRawMany(),
      this.dataSource
        .getRepository(Return)
        .createQueryBuilder('ret')
        .leftJoin('ret.constructionSite', 'site')
        .where('site.id = :id', { id })
        .select('ret.id', 'id')
        .addSelect('ret.date', 'date')
        .addSelect('ret.observation', 'observation')
        .addSelect('ret.confirmed', 'confirmed')
        .addSelect('ret.bonRetour', 'bonRetour')
        .addSelect(
          '(SELECT COUNT(*) FROM return_items fri WHERE fri.returnId = ret.id)',
          'itemCount',
        )
        .addSelect(
          '(SELECT COALESCE(SUM(fri.returnedStock), 0) FROM return_items fri WHERE fri.returnId = ret.id)',
          'totalReturnedQuantity',
        )
        .orderBy('ret.date', 'DESC')
        .addOrderBy('ret.id', 'DESC')
        .getRawMany(),
      this.dataSource
        .getRepository(Export)
        .createQueryBuilder('exp')
        .leftJoin('exp.constructionSite', 'site')
        .where('site.id = :id', { id })
        .select('exp.id', 'id')
        .addSelect('exp.date', 'date')
        .addSelect('exp.observation', 'observation')
        .addSelect('exp.confirmed', 'confirmed')
        .addSelect('exp.exportType', 'exportType')
        .addSelect('exp.ficheExpedition', 'ficheExpedition')
        .addSelect(
          '(SELECT COUNT(*) FROM export_items fei WHERE fei.exportId = exp.id)',
          'itemCount',
        )
        .addSelect(
          '(SELECT COALESCE(SUM(fei.exitedStock), 0) FROM export_items fei WHERE fei.exportId = exp.id)',
          'totalQuantity',
        )
        .addSelect(
          '(SELECT COALESCE(SUM(fei.exitedStock * fei.unitPrice), 0) FROM export_items fei WHERE fei.exportId = exp.id)',
          'totalValue',
        )
        .orderBy('exp.date', 'DESC')
        .addOrderBy('exp.id', 'DESC')
        .getRawMany(),
    ]);

    const tasks = taskRows.map((row) => {
      const deadline = toDateOnly(row.deadline);
      const status = row.status;
      return {
        id: toNumber(row.id),
        name: row.name,
        description: row.description ?? null,
        startDate: toDateOnly(row.startDate),
        deadline,
        status,
        overdue: deadline !== null && deadline < today && status !== 'completed',
        constructionSiteId: toNumber(row.constructionSiteId),
        createdAt: toIsoDateTime(row.createdAt),
      };
    });

    const byStatus: Record<string, number> = {
      pending: 0,
      in_progress: 0,
      completed: 0,
    };
    for (const task of tasks) {
      byStatus[task.status] = (byStatus[task.status] ?? 0) + 1;
    }

    return {
      id: site.id,
      name: site.name,
      address: site.address,
      locationType: site.locationType,
      lat: nullableNumber(site.lat),
      long: nullableNumber(site.long),
      status: site.status,
      createdAt: toIsoDateTime(site.createdAt),
      updatedAt: toIsoDateTime(site.updatedAt),
      taskSummary: {
        total: tasks.length,
        byStatus,
        overdue: tasks.filter((task) => task.overdue).length,
      },
      tasks,
      productRequests: requestRows.map((row) => ({
        id: toNumber(row.id),
        date: toDateOnly(row.date),
        observation: row.observation ?? null,
        confirmed: toBoolean(row.confirmed),
        ficheExpedition: row.ficheExpedition ?? null,
        itemCount: toNumber(row.itemCount),
        totalRequestedQuantity: round2(toNumber(row.totalRequestedQuantity)),
      })),
      returns: returnRows.map((row) => ({
        id: toNumber(row.id),
        date: toDateOnly(row.date),
        observation: row.observation ?? null,
        confirmed: toBoolean(row.confirmed),
        bonRetour: row.bonRetour ?? null,
        itemCount: toNumber(row.itemCount),
        totalReturnedQuantity: round2(toNumber(row.totalReturnedQuantity)),
      })),
      exports: exportRows.map((row) => ({
        id: toNumber(row.id),
        date: toDateOnly(row.date),
        observation: row.observation ?? null,
        confirmed: toBoolean(row.confirmed),
        exportType: row.exportType,
        ficheExpedition: row.ficheExpedition ?? null,
        itemCount: toNumber(row.itemCount),
        totalQuantity: round2(toNumber(row.totalQuantity)),
        totalValue: round2(toNumber(row.totalValue)),
      })),
      note: 'Site managers are account records and are intentionally excluded from AI agent data. Use get_record on product_requests/returns/exports ids for full item breakdowns.',
    };
  }

  // ---------------------------------------------------------------------------
  // Tasks
  // ---------------------------------------------------------------------------

  private async listTasks(input: ListRecordsInput): Promise<ListRecordsResult> {
    if (input.status && !TASK_STATUSES.has(input.status)) {
      throw new AgentToolError(
        'INVALID_INPUT',
        `Invalid task status "${input.status}". Allowed: pending, in_progress, completed.`,
      );
    }
    assertDateRange(input.dateFrom, input.dateTo);
    const today = todayIso();
    const base = this.dataSource
      .getRepository(Task)
      .createQueryBuilder('task')
      .leftJoin('task.constructionSite', 'site');

    if (input.search) {
      base.andWhere(
        `(LOWER(task.name) LIKE :search
          OR LOWER(COALESCE(task.description, '')) LIKE :search
          OR LOWER(COALESCE(site.name, '')) LIKE :search)`,
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.status) {
      base.andWhere('task.status = :status', { status: input.status });
    }
    if (input.constructionSiteId) {
      base.andWhere(
        '(task.constructionSiteId = :siteId OR site.id = :siteId)',
        { siteId: input.constructionSiteId },
      );
    }
    if (input.dateFrom) {
      base.andWhere('task.deadline >= :dateFrom', {
        dateFrom: input.dateFrom,
      });
    }
    if (input.dateTo) {
      base.andWhere('task.deadline <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.overdue !== undefined) {
      if (input.overdue) {
        base.andWhere(
          "task.deadline < :today AND task.status != 'completed'",
          { today },
        );
      } else {
        base.andWhere(
          "(task.deadline >= :today OR task.status = 'completed')",
          { today },
        );
      }
    }

    const total = await this.countTotal(base, 'task');
    const rows = await base
      .clone()
      .select('task.id', 'id')
      .addSelect('task.name', 'name')
      .addSelect('task.description', 'description')
      .addSelect('task.startDate', 'startDate')
      .addSelect('task.deadline', 'deadline')
      .addSelect('task.status', 'status')
      .addSelect('task.constructionSiteId', 'constructionSiteId')
      .addSelect('task.createdAt', 'createdAt')
      .addSelect('site.id', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('site.address', 'siteAddress')
      .addSelect('site.status', 'siteStatus')
      .orderBy('task.deadline', 'ASC')
      .addOrderBy('task.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => {
      const deadline = toDateOnly(row.deadline);
      const status = row.status;
      return {
        id: toNumber(row.id),
        name: row.name,
        description: row.description ?? null,
        startDate: toDateOnly(row.startDate),
        deadline,
        status,
        overdue: deadline !== null && deadline < today && status !== 'completed',
        constructionSiteId: toNumber(row.constructionSiteId),
        constructionSite:
          row.siteId === null || row.siteId === undefined
            ? null
            : {
                id: toNumber(row.siteId),
                name: row.siteName,
                address: row.siteAddress ?? null,
                status: row.siteStatus ?? null,
              },
        createdAt: toIsoDateTime(row.createdAt),
      };
    });

    return this.result('tasks', total, items, input, {
      note: 'dateFrom/dateTo and overdue apply to task deadlines. Overdue means deadline is before today and status is not completed.',
    });
  }

  private async getTask(id: number) {
    const task = await this.dataSource.getRepository(Task).findOne({
      where: { id },
      relations: ['constructionSite'],
      loadEagerRelations: false,
    });
    if (!task) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Task with id ${id} was not found.`,
        'Use list_records with entity "tasks" to find valid task ids.',
      );
    }
    const today = todayIso();
    const deadline = toDateOnly(task.deadline);
    return {
      id: task.id,
      name: task.name,
      description: task.description ?? null,
      startDate: toDateOnly(task.startDate),
      deadline,
      status: task.status,
      overdue:
        deadline !== null && deadline < today && task.status !== TaskStatus.COMPLETED,
      constructionSiteId: task.constructionSiteId,
      constructionSite: task.constructionSite
        ? {
            id: task.constructionSite.id,
            name: task.constructionSite.name,
            address: task.constructionSite.address,
            locationType: task.constructionSite.locationType,
            status: task.constructionSite.status,
            createdAt: toIsoDateTime(task.constructionSite.createdAt),
            updatedAt: toIsoDateTime(task.constructionSite.updatedAt),
          }
        : null,
      createdAt: toIsoDateTime(task.createdAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Calendar events
  // ---------------------------------------------------------------------------

  private async listEvents(input: ListRecordsInput): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const today = todayIso();
    const base = this.dataSource
      .getRepository(CustomEvent)
      .createQueryBuilder('event');

    if (input.search) {
      base.andWhere(
        "LOWER(event.name) LIKE :search OR LOWER(COALESCE(event.description, '')) LIKE :search",
        { search: `%${input.search.toLowerCase()}%` },
      );
    }
    if (input.dateFrom) {
      base.andWhere('event.date >= :dateFrom', { dateFrom: input.dateFrom });
    }
    if (input.dateTo) {
      base.andWhere('event.date <= :dateTo', { dateTo: input.dateTo });
    }
    if (input.upcoming !== undefined) {
      if (input.upcoming) {
        base.andWhere('event.date >= :today', { today });
      } else {
        base.andWhere('event.date < :today', { today });
      }
    }

    const total = await this.countTotal(base, 'event');
    const rows = await base
      .clone()
      .select('event.id', 'id')
      .addSelect('event.name', 'name')
      .addSelect('event.description', 'description')
      .addSelect('event.date', 'date')
      .addSelect('event.reminderSentAt', 'reminderSentAt')
      .addSelect('event.createdAt', 'createdAt')
      .addSelect('event.updatedAt', 'updatedAt')
      .orderBy('event.date', 'ASC')
      .addOrderBy('event.id', 'ASC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => {
      const date = toDateOnly(row.date);
      return {
        id: toNumber(row.id),
        name: row.name,
        description: row.description,
        date,
        upcoming: date !== null && date >= today,
        reminderSent: row.reminderSentAt !== null && row.reminderSentAt !== undefined,
        reminderSentAt: toIsoDateTime(row.reminderSentAt),
        createdAt: toIsoDateTime(row.createdAt),
        updatedAt: toIsoDateTime(row.updatedAt),
      };
    });

    return this.result('events', total, items, input, {
      note: 'upcoming=true keeps events dated today or later; upcoming=false keeps past events. dateFrom/dateTo filter the event date.',
    });
  }

  private async getEvent(id: number) {
    const event = await this.dataSource
      .getRepository(CustomEvent)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!event) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Calendar event with id ${id} was not found.`,
        'Use list_records with entity "events" to find valid event ids.',
      );
    }
    const today = todayIso();
    const date = toDateOnly(event.date);
    return {
      id: event.id,
      name: event.name,
      description: event.description,
      date,
      upcoming: date !== null && date >= today,
      reminderSent: event.reminderSentAt !== null && event.reminderSentAt !== undefined,
      reminderSentAt: toIsoDateTime(event.reminderSentAt),
      createdAt: toIsoDateTime(event.createdAt),
      updatedAt: toIsoDateTime(event.updatedAt),
    };
  }

  // ---------------------------------------------------------------------------
  // Notifications (no actor or recipient account identifiers)
  // ---------------------------------------------------------------------------

  private async listNotifications(
    input: ListRecordsInput,
  ): Promise<ListRecordsResult> {
    assertDateRange(input.dateFrom, input.dateTo);
    const base = this.dataSource
      .getRepository(Notification)
      .createQueryBuilder('notification');

    if (input.search) {
      base.andWhere('LOWER(notification.message) LIKE :search', {
        search: `%${input.search.toLowerCase()}%`,
      });
    }
    if (input.type) {
      base.andWhere('notification.type = :type', { type: input.type });
    }
    if (input.dateFrom) {
      base.andWhere('DATE(notification.date) >= :dateFrom', {
        dateFrom: input.dateFrom,
      });
    }
    if (input.dateTo) {
      base.andWhere('DATE(notification.date) <= :dateTo', {
        dateTo: input.dateTo,
      });
    }

    const total = await this.countTotal(base, 'notification');
    const rows = await base
      .clone()
      .select('notification.id', 'id')
      .addSelect('notification.type', 'type')
      .addSelect('notification.message', 'message')
      .addSelect('notification.date', 'date')
      .addSelect(
        '(SELECT COUNT(*) FROM notification_seen fns WHERE fns.notificationId = notification.id)',
        'seenByCount',
      )
      .addSelect(
        '(SELECT COUNT(*) FROM user_notifications fun WHERE fun.notificationId = notification.id)',
        'recipientCount',
      )
      .addSelect(
        '(SELECT COALESCE(SUM(fun.isSeen), 0) FROM user_notifications fun WHERE fun.notificationId = notification.id)',
        'recipientSeenCount',
      )
      .orderBy('notification.date', 'DESC')
      .addOrderBy('notification.id', 'DESC')
      .limit(input.limit)
      .offset(input.offset)
      .getRawMany();

    const items = rows.map((row) => ({
      id: toNumber(row.id),
      type: row.type,
      message: row.message,
      date: toIsoDateTime(row.date),
      seenByCount: toNumber(row.seenByCount),
      recipientCount: toNumber(row.recipientCount),
      recipientSeenCount: toNumber(row.recipientSeenCount),
    }));

    return this.result('notifications', total, items, input, {
      note: 'Notification actor and recipient accounts are intentionally not exposed; only aggregate seen/recipient counts are returned. dateFrom/dateTo filter the notification date.',
    });
  }

  private async getNotification(id: number) {
    const notification = await this.dataSource
      .getRepository(Notification)
      .findOne({ where: { id }, loadEagerRelations: false });
    if (!notification) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Notification with id ${id} was not found.`,
        'Use list_records with entity "notifications" to find valid notification ids.',
      );
    }

    const [seenByCount, recipientCount, recipientSeenRow] = await Promise.all([
      this.dataSource
        .getRepository(NotificationSeen)
        .count({ where: { notificationId: id } }),
      this.dataSource
        .getRepository(UserNotification)
        .count({ where: { notificationId: id } }),
      this.dataSource
        .getRepository(UserNotification)
        .createQueryBuilder('un')
        .where('un.notificationId = :id', { id })
        .select('COALESCE(SUM(un.isSeen), 0)', 'seen')
        .getRawOne(),
    ]);

    return {
      id: notification.id,
      type: notification.type,
      message: notification.message,
      date: toIsoDateTime(notification.date),
      seenByCount,
      recipientCount,
      recipientSeenCount: toNumber(recipientSeenRow?.seen),
      note: 'Notification actor and recipient accounts are intentionally not exposed; only aggregate seen/recipient counts are returned.',
    };
  }
}
