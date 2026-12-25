import { WebsocketGateway } from './websocket.gateway';
import { PermissionName } from '../../roles-module/permission.enum';

function createSocket(id: string, overrides: Record<string, any> = {}) {
  return {
    id,
    connected: true,
    disconnected: false,
    data: {} as Record<string, unknown>,
    handshake: {
      auth: {},
      headers: {},
    },
    join: jest.fn().mockResolvedValue(undefined),
    emit: jest.fn(),
    disconnect: jest.fn(),
    ...overrides,
  } as any;
}

function createGateway(options: {
  verifiedPayload?: { sub: number; username?: string } | Error;
  account?: any;
}) {
  const jwtService = {
    verify: jest.fn(() => {
      if (options.verifiedPayload instanceof Error) {
        throw options.verifiedPayload;
      }
      return options.verifiedPayload ?? { sub: 7 };
    }),
  };
  const accountRepository = {
    findOne: jest.fn().mockResolvedValue(options.account ?? null),
  };
  const gateway = new WebsocketGateway(
    jwtService as any,
    accountRepository as any,
  );
  return { gateway, jwtService, accountRepository };
}

const permittedAccount = {
  id: 7,
  confirmed: true,
  role: {
    permissions: [{ name: PermissionName.RECEIVE_NOTIFICATIONS }],
  },
};

describe('WebsocketGateway', () => {
  it('registers authenticated clients with the notifications permission', async () => {
    const { gateway, accountRepository } = createGateway({
      verifiedPayload: { sub: 7 },
      account: permittedAccount,
    });
    const socket = createSocket('socket-1', {
      handshake: { auth: { token: 'valid-token' }, headers: {} },
    });

    await gateway.handleConnection(socket);

    expect(accountRepository.findOne).toHaveBeenCalledWith({
      where: { id: 7 },
      relations: ['role', 'role.permissions'],
    });
    expect(socket.join).toHaveBeenCalledWith('user_7');
    expect(socket.join).toHaveBeenCalledWith('notifications');
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(gateway.getConnectionCount(7)).toBe(1);
    expect(gateway.getConnectedAccountIds()).toEqual([7]);

    gateway.emitToAccount(7, 'notification', { id: 1 });

    expect(socket.emit).toHaveBeenCalledWith('notification', { id: 1 });
  });

  it('accepts the httpOnly access_token cookie as fallback', async () => {
    const { gateway } = createGateway({
      verifiedPayload: { sub: 7 },
      account: permittedAccount,
    });
    const socket = createSocket('socket-cookie', {
      handshake: {
        auth: {},
        headers: { cookie: 'other=1; access_token=cookie-token' },
      },
    });

    await gateway.handleConnection(socket);

    expect(gateway.getConnectionCount(7)).toBe(1);
  });

  it('rejects clients without a token', async () => {
    const { gateway, jwtService } = createGateway({
      account: permittedAccount,
    });
    const socket = createSocket('socket-no-token');

    await gateway.handleConnection(socket);

    expect(jwtService.verify).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalled();
    expect(gateway.getConnectedAccountIds()).toEqual([]);
  });

  it('rejects clients with an invalid token', async () => {
    const { gateway } = createGateway({
      verifiedPayload: new Error('jwt malformed'),
      account: permittedAccount,
    });
    const socket = createSocket('socket-invalid', {
      handshake: { auth: { token: 'bad' }, headers: {} },
    });

    await gateway.handleConnection(socket);

    expect(socket.disconnect).toHaveBeenCalled();
    expect(gateway.getConnectedAccountIds()).toEqual([]);
  });

  it('registers confirmed accounts without the notifications permission but excludes them from notifications', async () => {
    const { gateway } = createGateway({
      verifiedPayload: { sub: 7 },
      account: {
        id: 7,
        confirmed: true,
        role: { permissions: [{ name: PermissionName.ACCESS_PRODUCTS_PAGE }] },
      },
    });
    const socket = createSocket('socket-no-notifications', {
      handshake: { auth: { token: 'valid-token' }, headers: {} },
    });

    await gateway.handleConnection(socket);

    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.join).toHaveBeenCalledWith('user_7');
    expect(socket.join).not.toHaveBeenCalledWith('notifications');
    expect(gateway.getConnectedAccountIds()).toEqual([7]);
  });

  it('rejects unconfirmed accounts', async () => {
    const { gateway } = createGateway({
      verifiedPayload: { sub: 7 },
      account: {
        id: 7,
        confirmed: false,
        role: { permissions: [{ name: PermissionName.RECEIVE_NOTIFICATIONS }] },
      },
    });
    const socket = createSocket('socket-unconfirmed', {
      handshake: { auth: { token: 'valid-token' }, headers: {} },
    });

    await gateway.handleConnection(socket);

    expect(socket.disconnect).toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
    expect(gateway.getConnectedAccountIds()).toEqual([]);
  });

  it('tracks multiple sockets per account and removes them on disconnect', async () => {
    const { gateway } = createGateway({
      verifiedPayload: { sub: 7 },
      account: permittedAccount,
    });
    const first = createSocket('socket-a', {
      handshake: { auth: { token: 'token' }, headers: {} },
    });
    const second = createSocket('socket-b', {
      handshake: { auth: { token: 'token' }, headers: {} },
    });

    await gateway.handleConnection(first);
    await gateway.handleConnection(second);

    expect(gateway.getConnectionCount(7)).toBe(2);

    gateway.emitToAccount(7, 'notification', { id: 2 });
    expect(first.emit).toHaveBeenCalledWith('notification', { id: 2 });
    expect(second.emit).toHaveBeenCalledWith('notification', { id: 2 });

    gateway.handleDisconnect(first);
    expect(gateway.getConnectionCount(7)).toBe(1);

    gateway.handleDisconnect(second);
    expect(gateway.getConnectionCount(7)).toBe(0);
    expect(gateway.getConnectedAccountIds()).toEqual([]);
  });
});
