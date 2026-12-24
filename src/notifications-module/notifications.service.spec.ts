import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { Notification } from './entities/notification.entity';
import { NotificationSeen } from './entities/notification-seen.entity';
import { NotificationType } from './enums/notification-type.enum';

function createQueryBuilderMock(overrides: Record<string, jest.Mock> = {}) {
  const builder: Record<string, jest.Mock> = {
    select: jest.fn(),
    leftJoin: jest.fn(),
    innerJoinAndSelect: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    getMany: jest.fn().mockResolvedValue([]),
    getRawMany: jest.fn().mockResolvedValue([]),
    insert: jest.fn(),
    into: jest.fn(),
    values: jest.fn(),
    orIgnore: jest.fn(),
    execute: jest.fn().mockResolvedValue({}),
    ...overrides,
  };

  // Every fluent call returns the same builder unless overridden.
  for (const method of [
    'select',
    'leftJoin',
    'innerJoinAndSelect',
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
  ]) {
    if (!overrides[method]) {
      builder[method].mockReturnValue(builder);
    }
  }
  for (const method of ['insert', 'into', 'values', 'orIgnore']) {
    if (!overrides[method]) {
      builder[method].mockReturnValue(builder);
    }
  }

  return builder;
}

function buildService(options: {
  notificationRepository: Record<string, jest.Mock>;
  notificationSeenRepository: Record<string, jest.Mock>;
  userNotificationRepository?: Record<string, jest.Mock>;
}) {
  const websocketService = { broadcast: jest.fn() };
  const service = new NotificationsService(
    options.notificationRepository as any,
    options.notificationSeenRepository as any,
    {} as any,
    websocketService as any,
    options.userNotificationRepository as any,
  );
  return { service, websocketService };
}

const baseNotification = {
  id: 7,
  date: new Date('2026-01-01T10:00:00Z'),
  message: 'Hello',
  type: NotificationType.NEW_IMPORT,
} as Notification;

describe('NotificationsService', () => {
  describe('findUnseenForUser', () => {
    it('returns every unseen notification as not seen', async () => {
      const builder = createQueryBuilderMock({
        getMany: jest.fn().mockResolvedValue([baseNotification]),
      });
      const notificationRepository = {
        createQueryBuilder: jest.fn().mockReturnValue(builder),
      };

      const { service } = buildService({
        notificationRepository,
        notificationSeenRepository: {},
      });

      const result = await service.findUnseenForUser(
        3,
        new Date('2025-06-01T00:00:00Z'),
      );

      expect(builder.leftJoin).toHaveBeenCalledWith(
        NotificationSeen,
        'seen',
        expect.stringContaining('seen.accountId = :accountId'),
        { accountId: 3 },
      );
      expect(builder.where).toHaveBeenCalledWith('seen.notificationId IS NULL');
      expect(builder.andWhere).toHaveBeenCalledWith(
        'notification.date >= :since',
        { since: new Date('2025-06-01T00:00:00Z') },
      );
      expect(result.data.items).toEqual([
        { ...baseNotification, isSeen: false },
      ]);
    });

    it('does not filter by date when the account creation date is unknown', async () => {
      const builder = createQueryBuilderMock();
      const { service } = buildService({
        notificationRepository: {
          createQueryBuilder: jest.fn().mockReturnValue(builder),
        },
        notificationSeenRepository: {},
      });

      await service.findUnseenForUser(3);

      expect(builder.andWhere).toHaveBeenCalledTimes(1);
      expect(builder.andWhere).toHaveBeenCalledWith(
        '(notification.actorAccountId IS NULL OR notification.actorAccountId != :accountId)',
        { accountId: 3 },
      );
    });
  });

  describe('create', () => {
    it('persists the triggering account id so it is excluded from distribution', async () => {
      const notificationRepository = {
        create: jest.fn((entity) => entity),
        save: jest.fn(async (entity) => ({ ...entity, id: 11 })),
      };
      const { service, websocketService } = buildService({
        notificationRepository,
        notificationSeenRepository: {},
      });

      const result = await service.create(
        {
          message: 'Nouvel import créé',
          type: NotificationType.NEW_IMPORT,
        },
        42,
      );

      expect(notificationRepository.create).toHaveBeenCalledWith({
        message: 'Nouvel import créé',
        type: NotificationType.NEW_IMPORT,
        actorAccountId: 42,
      });
      expect(result.data.actorAccountId).toBe(42);
      expect(websocketService.broadcast).toHaveBeenCalledWith(
        'notification',
        expect.objectContaining({ actorAccountId: 42 }),
      );
    });

    it('stores no actor for system notifications', async () => {
      const notificationRepository = {
        create: jest.fn((entity) => entity),
        save: jest.fn(async (entity) => ({ ...entity, id: 12 })),
      };
      const { service } = buildService({
        notificationRepository,
        notificationSeenRepository: {},
      });

      const result = await service.create({
        message: 'Rappel d\u2019événement',
        type: NotificationType.EVENT_REMINDER,
      });

      expect(result.data.actorAccountId).toBeNull();
    });
  });

  describe('personal inbox', () => {
    it('never exposes inbox rows for notifications triggered by the account', async () => {
      const builder = createQueryBuilderMock();
      const { service } = buildService({
        notificationRepository: {},
        notificationSeenRepository: {},
        userNotificationRepository: {
          createQueryBuilder: jest.fn().mockReturnValue(builder),
        },
      });

      await service.findUnseenForInbox(3);

      expect(builder.andWhere).toHaveBeenCalledWith(
        '(notification.actorAccountId IS NULL OR notification.actorAccountId != :accountId)',
        { accountId: 3 },
      );
    });

    it('refuses to return an inbox entry triggered by the account', async () => {
      const { service } = buildService({
        notificationRepository: {},
        notificationSeenRepository: {},
        userNotificationRepository: {
          findOne: jest.fn().mockResolvedValue({
            id: 1,
            notificationId: 7,
            accountId: 3,
            isSeen: false,
            notification: { ...baseNotification, actorAccountId: 3 },
          }),
        },
      });

      await expect(
        service.markInboxOneAsSeen(1, 3),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('markAllAsSeen', () => {
    it('inserts one row per unseen notification and ignores duplicates', async () => {
      const builder = createQueryBuilderMock({
        getRawMany: jest.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
      });
      const notificationRepository = {
        createQueryBuilder: jest.fn().mockReturnValue(builder),
      };
      const insertBuilder = createQueryBuilderMock();
      const notificationSeenRepository = {
        createQueryBuilder: jest.fn().mockReturnValue(insertBuilder),
      };

      const { service } = buildService({
        notificationRepository,
        notificationSeenRepository,
      });

      await service.markAllAsSeen(3, {
        type: NotificationType.STOCK_ALERT,
      });

      expect(builder.andWhere).toHaveBeenCalledWith(
        'notification.type = :type',
        { type: NotificationType.STOCK_ALERT },
      );
      expect(insertBuilder.values).toHaveBeenCalledWith([
        { notificationId: 1, accountId: 3 },
        { notificationId: 2, accountId: 3 },
      ]);
      expect(insertBuilder.orIgnore).toHaveBeenCalled();
      expect(insertBuilder.execute).toHaveBeenCalled();
    });

    it('does not insert anything when there is nothing unseen', async () => {
      const builder = createQueryBuilderMock({
        getRawMany: jest.fn().mockResolvedValue([]),
      });
      const notificationSeenRepository = {
        createQueryBuilder: jest.fn(),
      };

      const { service } = buildService({
        notificationRepository: {
          createQueryBuilder: jest.fn().mockReturnValue(builder),
        },
        notificationSeenRepository,
      });

      await service.markAllAsSeen(3, {});

      expect(
        notificationSeenRepository.createQueryBuilder,
      ).not.toHaveBeenCalled();
    });
  });

  describe('markOneAsSeen', () => {
    it('throws when the notification does not exist', async () => {
      const { service } = buildService({
        notificationRepository: {
          findOne: jest.fn().mockResolvedValue(null),
        },
        notificationSeenRepository: {},
      });

      await expect(service.markOneAsSeen(99, 3)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('records the seen row for the requesting account', async () => {
      const insertBuilder = createQueryBuilderMock();
      const { service } = buildService({
        notificationRepository: {
          findOne: jest.fn().mockResolvedValue(baseNotification),
        },
        notificationSeenRepository: {
          createQueryBuilder: jest.fn().mockReturnValue(insertBuilder),
        },
      });

      const result = await service.markOneAsSeen(7, 3);

      expect(insertBuilder.values).toHaveBeenCalledWith({
        notificationId: 7,
        accountId: 3,
      });
      expect(result.data.isSeen).toBe(true);
    });
  });

  describe('findFiltered', () => {
    it('marks only notifications seen by the requesting account', async () => {
      const other = { ...baseNotification, id: 8 } as Notification;
      const { service } = buildService({
        notificationRepository: {
          find: jest.fn().mockResolvedValue([baseNotification, other]),
        },
        notificationSeenRepository: {
          find: jest
            .fn()
            .mockResolvedValue([{ notificationId: baseNotification.id }]),
        },
      });

      const result = await service.findFiltered({}, 3);

      expect(result.data.items).toEqual([
        { ...baseNotification, isSeen: true },
        { ...other, isSeen: false },
      ]);
    });
  });
});
