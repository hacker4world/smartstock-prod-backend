import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { Server, Socket } from 'socket.io';
import { isOriginAllowed } from '../cors/cors.config';
import { Account } from '../../accounts-module/entities/account.entity';
import { PermissionName } from '../../roles-module/permission.enum';

interface JwtPayload {
  sub: number;
  username: string;
  role: string | null;
  roleId: number | null;
}

@WebSocketGateway({
  cors: {
    // Read at connection time so CORS_ORIGINS from .env is already loaded.
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`Origin ${origin} is not allowed by CORS`));
      }
    },
    credentials: true,
  },
  namespace: '/',
})
export class WebsocketGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(WebsocketGateway.name);

  /**
   * Connected clients indexed by account id. One account can have several
   * open tabs/clients; every matching socket receives targeted events.
   * Every confirmed account may connect so it can receive its own AI agent
   * feedback; notifications themselves are only emitted to permitted accounts.
   */
  private readonly clientsByAccount = new Map<number, Map<string, Socket>>();

  constructor(
    private readonly jwtService: JwtService,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = this.extractToken(client);

    if (!token) {
      this.logger.warn(
        `Client ${client.id} sans token — déconnexion`,
      );
      client.disconnect();
      return;
    }

    let payload: JwtPayload;
    try {
      payload = this.jwtService.verify<JwtPayload>(token);
    } catch {
      this.logger.warn(
        `Client ${client.id} token invalide ou expiré — déconnexion`,
      );
      client.disconnect();
      return;
    }

    try {
      const account = await this.accountRepository.findOne({
        where: { id: payload.sub },
        relations: ['role', 'role.permissions'],
      });

      // The socket may have disconnected while the account was being loaded.
      if (client.disconnected) return;

      if (!account || !account.confirmed) {
        this.logger.warn(
          `Client ${client.id} associé à un compte introuvable ou non confirmé — déconnexion`,
        );
        client.disconnect();
        return;
      }

      const canReceiveNotifications =
        account.role?.permissions?.some(
          (permission) =>
            permission.name === PermissionName.RECEIVE_NOTIFICATIONS,
        ) ?? false;

      client.data.accountId = account.id;
      await client.join(`user_${account.id}`);
      if (canReceiveNotifications) {
        await client.join('notifications');
      }
      // The socket may have dropped while joining the room.
      if (client.disconnected) return;
      this.registerClient(account.id, client);

      this.logger.log(
        `Client ${client.id} authentifié pour le compte #${account.id}`,
      );
    } catch (error) {
      this.logger.warn(
        `Erreur lors de l'authentification du client ${client.id} — déconnexion: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket): void {
    this.unregisterClient(client);
    this.logger.log(`Client ${client.id} déconnecté`);
  }

  /** Number of open sockets for the given account. */
  getConnectionCount(accountId: number): number {
    return this.clientsByAccount.get(accountId)?.size ?? 0;
  }

  /** Account ids that currently have at least one connected client. */
  getConnectedAccountIds(): number[] {
    return Array.from(this.clientsByAccount.keys());
  }

  /** Emits an event to every open socket of the given account. */
  emitToAccount(accountId: number, event: string, data: unknown): void {
    const sockets = this.clientsByAccount.get(accountId);
    if (!sockets) return;

    for (const socket of sockets.values()) {
      if (socket.connected) {
        socket.emit(event, data);
      }
    }
  }

  private registerClient(accountId: number, client: Socket): void {
    let sockets = this.clientsByAccount.get(accountId);
    if (!sockets) {
      sockets = new Map();
      this.clientsByAccount.set(accountId, sockets);
    }
    sockets.set(client.id, client);
  }

  private unregisterClient(client: Socket): void {
    const accountId = client.data?.accountId as number | undefined;
    if (accountId == null) return;

    const sockets = this.clientsByAccount.get(accountId);
    if (!sockets) return;

    sockets.delete(client.id);
    if (sockets.size === 0) {
      this.clientsByAccount.delete(accountId);
    }
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      return authToken;
    }

    // Fallback: httpOnly cookie set by the login endpoint.
    const cookieHeader = client.handshake.headers?.cookie;
    if (typeof cookieHeader === 'string') {
      const cookie = cookieHeader
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith('access_token='));
      if (cookie) {
        const value = decodeURIComponent(cookie.slice('access_token='.length));
        if (value) return value;
      }
    }

    // Fallback: Authorization header.
    const authHeader = client.handshake.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }

    return null;
  }
}
