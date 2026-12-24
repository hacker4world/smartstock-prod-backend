import { NotificationDistributionService } from './notification-distribution.service';
import { Notification } from './entities/notification.entity';
import { PermissionName } from '../roles-module/permission.enum';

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
    const userNotificationRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(insertQuery),
    };

    const service = new NotificationDistributionService(
      notificationRepository as any,
      accountRepository as any,
      userNotificationRepository as any,
    );

    return {
      service,
      recipientQuery,
      insertQuery,
      notificationRepository,
    };
  }

  it('excludes the account that triggered the notification from recipients', async () => {
    const notification = {
      id: 10,
      actorAccountId: 5,
    } as Notification;
    const { service, recipientQuery, insertQuery } = buildService({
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
    expect(count).toBe(1);
  });

  it('distributes to every eligible account for system notifications', async () => {
    const notification = {
      id: 11,
      actorAccountId: null,
    } as Notification;
    const { service, recipientQuery, insertQuery } = buildService({
      notification,
      recipients: [{ id: 4 }, { id: 5 }],
    });

    const count = await service.distributeNotification(11);

    expect(recipientQuery.andWhere).not.toHaveBeenCalled();
    expect(insertQuery.values).toHaveBeenCalledWith([
      { accountId: 4, notificationId: 11, isSeen: false },
      { accountId: 5, notificationId: 11, isSeen: false },
    ]);
    expect(count).toBe(2);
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
