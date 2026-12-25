import { NotificationDistributionService } from './notification-distribution.service';
import { Notification } from './entities/notification.entity';
import { PermissionName } from '../roles-module/permission.enum';
import { NotificationType } from './enums/notification-type.enum';

function createQueryBuilderMock(overrides: Record<string, jest.Mock> = {}) {
  const builder: Record<string, jest.Mock> = {
    innerJoin: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    select: jest.fn(),
    distinct: jest.fn(),
    getRawMany: jest.fn().mockResolvedValue([]),
    insert: jest.fn(),
    into: jest.fn(),
    values: jest.fn(),
    orIgnore: jest.fn(),
    execute: jest.fn().mockResolvedValue({}),
    ...overrides,
  };

  for (const method of [
    'innerJoin',
    'where',
    'andWhere',
    'select',
    'distinct',
    'insert',
    'into',
    'values',
    'orIgnore',
  ]) {
    if (!overrides[method]) {
      builder[method].mockReturnValue(builder);
    }
  }

  return builder;
}

describe('NotificationDistributionService', () => {
  function buildService(options: {
    notification: Notification | null;
    recipients?: Array<{ id: number }>;
    existingAccountIds?: number[];
  }) {
    const recipientQuery = createQueryBuilderMock({
      getRawMany: jest
        .fn()
        .mockResolvedValue((options.recipients ?? []).map(({ id }) => ({ id }))),
    });
    const insertQuery = createQueryBuilderMock();
    const notificationRepository = {
      findOne: jest.fn().mockResolvedValue(options.notification),
    };
    const accountRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(recipientQuery),
    };

    const recipientIds = (options.recipients ?? []).map(({ id }) => Number(id));
    const existingAccountIds = new Set(options.existingAccountIds ?? []);
    const existingRows = recipientIds
      .filter((accountId) => existingAccountIds.has(accountId))
      .map((accountId, index) => ({
        id: 1000 + index,
        accountId,
        notificationId: options.notification?.id,
      }));
    const createdRows = recipientIds
      .filter((accountId) => !existingAccountIds.has(accountId))
      .map((accountId, index) => ({
        id: 100 + index,
        accountId,
        notificationId: options.notification?.id,
        isSeen: false,
      }));
    const userNotificationRepository = {
      find: jest
        .fn()
        .mockResolvedValueOnce(existingRows)
        .mockResolvedValueOnce(createdRows),
      createQueryBuilder: jest.fn().mockReturnValue(insertQuery),
    };
    const websocketService = {
      emitToUser: jest.fn(),
    };

    const service = new NotificationDistributionService(
      notificationRepository as any,
      accountRepository as any,
      userNotificationRepository as any,
      websocketService as any,
    );

    return {
      service,
      recipientQuery,
      insertQuery,
      notificationRepository,
      userNotificationRepository,
      websocketService,
    };
  }

  it('excludes the account that triggered the notification from recipients', async () => {
    const date = new Date('2026-12-20T10:00:00Z');
    const notification = {
      id: 10,
      date,
      message: 'Nouvel import créé',
      type: NotificationType.NEW_IMPORT,
      actorAccountId: 5,
    } as Notification;
    const { service, recipientQuery, insertQuery, websocketService } =
      buildService({
        notification,
        recipients: [{ id: 4 }],
      });

    const count = await service.distributeNotification(10);

    expect(recipientQuery.where).toHaveBeenCalledWith(
      'permission.name = :permission',
      { permission: PermissionName.RECEIVE_NOTIFICATIONS },
    );
    expect(recipientQuery.andWhere).toHaveBeenCalledWith(
      'account.id != :actorAccountId',
      { actorAccountId: 5 },
    );
    expect(insertQuery.values).toHaveBeenCalledWith([
      { accountId: 4, notificationId: 10, isSeen: false },
    ]);
    expect(websocketService.emitToUser).toHaveBeenCalledWith(4, 'notification', {
      id: 100,
      notificationId: 10,
      date,
      message: 'Nouvel import créé',
      type: NotificationType.NEW_IMPORT,
      isSeen: false,
    });
    expect(insertQuery.execute.mock.invocationCallOrder[0]).toBeLessThan(
      websocketService.emitToUser.mock.invocationCallOrder[0],
    );
    expect(count).toBe(1);
  });

  it('distributes to every eligible account for system notifications', async () => {
    const date = new Date('2026-12-20T10:00:00Z');
    const notification = {
      id: 11,
      date,
      message: 'Rappel événement',
      type: NotificationType.EVENT_REMINDER,
      actorAccountId: null,
    } as Notification;
    const { service, recipientQuery, insertQuery, websocketService } =
      buildService({
        notification,
        recipients: [{ id: 4 }, { id: 5 }],
      });

    const count = await service.distributeNotification(11);

    expect(recipientQuery.andWhere).not.toHaveBeenCalled();
    expect(insertQuery.values).toHaveBeenCalledWith([
      { accountId: 4, notificationId: 11, isSeen: false },
      { accountId: 5, notificationId: 11, isSeen: false },
    ]);
    expect(websocketService.emitToUser).toHaveBeenCalledTimes(2);
    expect(websocketService.emitToUser).toHaveBeenCalledWith(
      4,
      'notification',
      expect.objectContaining({ id: 100, notificationId: 11 }),
    );
    expect(websocketService.emitToUser).toHaveBeenCalledWith(
      5,
      'notification',
      expect.objectContaining({ id: 101, notificationId: 11 }),
    );
    expect(count).toBe(2);
  });

  it('does not insert or emit again when the notification was already distributed', async () => {
    const notification = {
      id: 12,
      date: new Date('2026-12-20T10:00:00Z'),
      message: 'Nouvelle sortie',
      type: NotificationType.NEW_EXPORT,
      actorAccountId: 5,
    } as Notification;
    const { service, insertQuery, websocketService, userNotificationRepository } =
      buildService({
        notification,
        recipients: [{ id: 4 }],
        existingAccountIds: [4],
      });

    const count = await service.distributeNotification(12);

    expect(insertQuery.values).not.toHaveBeenCalled();
    expect(websocketService.emitToUser).not.toHaveBeenCalled();
    expect(userNotificationRepository.find).toHaveBeenCalledTimes(1);
    expect(count).toBe(1);
  });

  it('does nothing when the notification no longer exists', async () => {
    const { service, recipientQuery } = buildService({
      notification: null,
    });

    const count = await service.distributeNotification(999);

    expect(count).toBe(0);
    expect(recipientQuery.getRawMany).not.toHaveBeenCalled();
  });
});
