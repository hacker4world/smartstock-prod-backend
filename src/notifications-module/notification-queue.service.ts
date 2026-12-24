import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConnectionOptions, Queue } from 'bullmq';

export const NOTIFICATION_QUEUE_NAME = 'notifications';
export const DISTRIBUTE_NOTIFICATION_JOB = 'distribute-notification';

export interface NotificationJobData {
  notificationId: number;
}

export interface RedisTarget {
  host: string;
  port: number;
}

/**
 * ioredis surfaces connection failures as an `AggregateError` on Node versions
 * that try both IPv4 and IPv6 for `localhost`. Its `message` is often empty,
 * so build a useful description from its nested errors/codes instead.
 */
export function describeRedisError(error: unknown): string {
  if (error instanceof AggregateError) {
    const messages = Array.from(
      new Set(error.errors.map(describeRedisError).filter(Boolean)),
    );
    if (messages.length > 0) return messages.join(', ');
  }

  if (error && typeof error === 'object') {
    const err = error as {
      message?: unknown;
      code?: unknown;
      errors?: unknown[];
    };
    if (typeof err.message === 'string' && err.message.trim().length > 0) {
      return err.message;
    }
    if (typeof err.code === 'string' && err.code.trim().length > 0) {
      return err.code;
    }
    if (Array.isArray(err.errors)) {
      const messages = Array.from(
        new Set(err.errors.map(describeRedisError).filter(Boolean)),
      );
      if (messages.length > 0) return messages.join(', ');
    }
  }

  if (typeof error === 'string' && error.trim().length > 0) {
    return error;
  }

  return 'erreur de connexion inconnue';
}

@Injectable()
export class NotificationQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationQueueService.name);
  private readonly queue: Queue<NotificationJobData>;
  private readonly workerConnection: ConnectionOptions;
  private readonly redisTarget: RedisTarget;
  private readonly redisErrorLogIntervalMs = 30_000;
  private lastRedisErrorLoggedAt = 0;

  constructor(configService: ConfigService) {
    this.redisTarget = this.resolveRedisTarget(configService);
    const baseOptions = this.getRedisBaseOptions(configService);

    // The queue fails fast when Redis is unavailable so event creation is not
    // blocked; NotificationsService falls back to direct distribution then.
    this.queue = new Queue<NotificationJobData>(NOTIFICATION_QUEUE_NAME, {
      connection: {
        ...baseOptions,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
      },
      skipWaitingForReady: true,
    });

    this.workerConnection = {
      ...baseOptions,
      enableReadyCheck: false,
      maxRetriesPerRequest: null,
    };

    this.queue.on('error', (error) => {
      const now = Date.now();
      if (now - this.lastRedisErrorLoggedAt < this.redisErrorLogIntervalMs) {
        return;
      }
      this.lastRedisErrorLoggedAt = now;
      this.logger.warn(
        `File BullMQ des notifications indisponible (Redis ${this.redisTarget.host}:${this.redisTarget.port}) : ${describeRedisError(
          error,
        )}. Distribution directe activée en attendant Redis.`,
      );
    });
  }

  /** Redis connection options used by the worker. */
  getWorkerConnection(): ConnectionOptions {
    return this.workerConnection;
  }

  /** Host/port currently targeted by the queue and worker. */
  getRedisTarget(): RedisTarget {
    return this.redisTarget;
  }

  async enqueueNotificationCreated(notificationId: number): Promise<void> {
    await this.queue.add(
      DISTRIBUTE_NOTIFICATION_JOB,
      { notificationId },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.queue.close();
    } catch {
      // The queue may never have connected to Redis.
    }
  }

  private getRedisBaseOptions(
    configService: ConfigService,
  ): ConnectionOptions {
    const { host, port } = this.redisTarget;
    const password = configService.get<string>('REDIS_PASSWORD');
    const username = configService.get<string>('REDIS_USERNAME');

    return {
      host,
      port,
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
    };
  }

  private resolveRedisTarget(configService: ConfigService): RedisTarget {
    return {
      host: configService.get<string>('REDIS_HOST') || 'localhost',
      port: Number(configService.get<string>('REDIS_PORT') || 6379),
    };
  }
}
