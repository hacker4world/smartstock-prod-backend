import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Worker } from 'bullmq';
import { NotificationDistributionService } from './notification-distribution.service';
import {
  DISTRIBUTE_NOTIFICATION_JOB,
  NOTIFICATION_QUEUE_NAME,
  NotificationJobData,
  NotificationQueueService,
  describeRedisError,
} from './notification-queue.service';

/**
 * BullMQ consumer that resolves the recipients of a newly created
 * notification, inserts their UserNotification inbox rows and pushes the new
 * inbox entries to those recipients over WebSockets.
 */
@Injectable()
export class NotificationWorkerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationWorkerService.name);
  private readonly redisErrorLogIntervalMs = 30_000;
  private worker?: Worker<NotificationJobData>;
  private lastRedisErrorLoggedAt = 0;

  constructor(
    private readonly notificationQueueService: NotificationQueueService,
    private readonly notificationDistributionService: NotificationDistributionService,
  ) {}

  onModuleInit(): void {
    this.worker = new Worker<NotificationJobData>(
      NOTIFICATION_QUEUE_NAME,
      async (job) => {
        if (job.name !== DISTRIBUTE_NOTIFICATION_JOB) return;
        await this.notificationDistributionService.distributeNotification(
          Number(job.data.notificationId),
        );
      },
      {
        connection: this.notificationQueueService.getWorkerConnection(),
        concurrency: 5,
      },
    );

    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `Échec de la distribution de la notification (job ${job?.id ?? 'inconnu'}) : ${describeRedisError(
          error,
        )}`,
      );
    });

    this.worker.on('error', (error) => {
      const now = Date.now();
      if (now - this.lastRedisErrorLoggedAt < this.redisErrorLogIntervalMs) {
        return;
      }
      this.lastRedisErrorLoggedAt = now;
      const { host, port } = this.notificationQueueService.getRedisTarget();
      this.logger.warn(
        `Worker BullMQ des notifications indisponible (Redis ${host}:${port}) : ${describeRedisError(
          error,
        )}. Les notifications sont distribuées directement en attendant Redis.`,
      );
    });

    this.worker.on('ready', () => {
      this.lastRedisErrorLoggedAt = 0;
      this.logger.log('Worker BullMQ des notifications connecté à Redis.');
    });
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.worker?.close();
    } catch {
      // The worker may never have connected to Redis.
    }
  }
}
