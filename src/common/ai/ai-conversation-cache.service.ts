import {
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { StoredAiMessage } from './conversation.types';

const KEY_PREFIX = 'ai:conversation:history:';
const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const RETRY_BACKOFF_MS = 30_000;
const ERROR_LOG_INTERVAL_MS = 30_000;

function describeCacheError(error: unknown): string {
  if (error instanceof AggregateError) {
    const messages = Array.from(
      new Set(error.errors.map(describeCacheError).filter(Boolean)),
    );
    if (messages.length > 0) return messages.join(', ');
  }
  if (error && typeof error === 'object') {
    const record = error as { message?: unknown; code?: unknown };
    if (typeof record.message === 'string' && record.message.trim() !== '') {
      return record.message;
    }
    if (typeof record.code === 'string' && record.code.trim() !== '') {
      return record.code;
    }
  }
  if (typeof error === 'string' && error.trim() !== '') return error;
  return 'unknown Redis error';
}

/**
 * Best-effort Redis cache for ordered conversation history.
 *
 * The database remains the source of truth: when Redis is unavailable every
 * operation silently falls back to the database and retries after a short
 * backoff so the assistant never stops working because of the cache.
 */
@Injectable()
export class AiConversationCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(AiConversationCacheService.name);
  private readonly host: string;
  private readonly port: number;
  private readonly username?: string;
  private readonly password?: string;
  private readonly ttlSeconds: number;
  private client: Redis | null = null;
  private connecting: Promise<Redis | null> | null = null;
  private unavailableUntil = 0;
  private lastErrorLogAt = 0;

  constructor(configService: ConfigService) {
    this.host = configService.get<string>('REDIS_HOST') || 'localhost';
    this.port = Number(configService.get<string>('REDIS_PORT') || 6379);
    const username = configService.get<string>('REDIS_USERNAME')?.trim();
    const password = configService.get<string>('REDIS_PASSWORD')?.trim();
    this.username = username || undefined;
    this.password = password || undefined;

    const configuredTtl = Number(
      configService.get<string>('AI_CONVERSATION_CACHE_TTL_SECONDS'),
    );
    this.ttlSeconds =
      Number.isFinite(configuredTtl) && configuredTtl > 0
        ? configuredTtl
        : DEFAULT_TTL_SECONDS;
  }

  async get(conversationId: number): Promise<StoredAiMessage[] | null> {
    const client = await this.getClient();
    if (!client) return null;

    try {
      const raw = await client.get(this.key(conversationId));
      if (!raw) return null;

      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return null;

      return parsed as StoredAiMessage[];
    } catch (error) {
      this.reportFailure('read', error);
      await this.dropClient();
      return null;
    }
  }

  async set(
    conversationId: number,
    messages: StoredAiMessage[],
  ): Promise<void> {
    const client = await this.getClient();
    if (!client) return;

    try {
      await client.set(
        this.key(conversationId),
        JSON.stringify(messages),
        'EX',
        this.ttlSeconds,
      );
    } catch (error) {
      this.reportFailure('write', error);
      await this.dropClient();
    }
  }

  async invalidate(conversationId: number): Promise<void> {
    const client = await this.getClient();
    if (!client) return;

    try {
      await client.del(this.key(conversationId));
    } catch (error) {
      this.reportFailure('delete', error);
      await this.dropClient();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.dropClient();
  }

  private key(conversationId: number): string {
    return `${KEY_PREFIX}${conversationId}`;
  }

  private createClient(): Redis {
    const client = new Redis({
      host: this.host,
      port: this.port,
      ...(this.username ? { username: this.username } : {}),
      ...(this.password ? { password: this.password } : {}),
      lazyConnect: true,
      enableReadyCheck: false,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      retryStrategy: () => null,
    });

    client.on('error', (error) => {
      this.reportFailure('connection', error);
    });

    return client;
  }

  private async getClient(): Promise<Redis | null> {
    if (Date.now() < this.unavailableUntil) return null;
    if (this.client?.status === 'ready') return this.client;
    if (this.connecting) return this.connecting;

    this.connecting = this.connect()
      .catch(() => null)
      .finally(() => {
        this.connecting = null;
      });

    return this.connecting;
  }

  private async connect(): Promise<Redis | null> {
    let client = this.client;
    if (!client || client.status === 'end' || client.status === 'close') {
      client?.disconnect();
      client = this.createClient();
      this.client = client;
    }

    try {
      if (client.status === 'wait') {
        await client.connect();
      }
      if (client.status === 'ready') return client;

      this.unavailableUntil = Date.now() + RETRY_BACKOFF_MS;
      return null;
    } catch (error) {
      this.reportFailure('connect', error);
      this.unavailableUntil = Date.now() + RETRY_BACKOFF_MS;
      await this.dropClient(client);
      return null;
    }
  }

  private async dropClient(client: Redis | null = this.client): Promise<void> {
    if (!client) return;
    if (this.client === client) this.client = null;
    try {
      client.disconnect();
    } catch {
      // The connection may already be closed.
    }
  }

  private reportFailure(action: string, error: unknown): void {
    const now = Date.now();
    if (now - this.lastErrorLogAt < ERROR_LOG_INTERVAL_MS) return;
    this.lastErrorLogAt = now;
    this.logger.warn(
      `Redis conversation cache ${action} failed (${this.host}:${this.port}): ${describeCacheError(error)}. Falling back to database history.`,
    );
  }
}
