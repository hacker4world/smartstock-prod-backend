import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { CustomEvent } from './entity/event.entity';
import { NotificationsService } from '../notifications-module/notifications.service';

/** Number of days ahead of the event at which the reminder is sent. */
export const EVENT_REMINDER_DAYS = 3;

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/** Normalizes a DATE column value to a `yyyy-MM-dd` string. */
function toDateOnly(value: Date | string): string {
  if (typeof value === 'string') {
    return value.slice(0, 10);
  }
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** Difference in calendar days between two `yyyy-MM-dd` strings. */
function daysBetween(fromDateOnly: string, toDateOnly: string): number {
  const from = Date.parse(`${fromDateOnly}T00:00:00Z`);
  const to = Date.parse(`${toDateOnly}T00:00:00Z`);
  return Math.round((to - from) / DAY_IN_MS);
}

function formatFrenchDate(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-');
  return `${day}/${month}/${year}`;
}

function buildMessage(event: CustomEvent, daysRemaining: number): string {
  const formattedDate = formatFrenchDate(toDateOnly(event.date));
  const when =
    daysRemaining === 0
      ? "aujourd'hui"
      : daysRemaining === 1
        ? 'demain'
        : `dans ${daysRemaining} jours`;

  return `Rappel : l'événement "${event.name}" a lieu ${when} (${formattedDate}).`;
}

@Injectable()
export class EventReminderService {
  private readonly logger = new Logger(EventReminderService.name);

  constructor(
    @InjectRepository(CustomEvent)
    private readonly eventRepository: Repository<CustomEvent>,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * Scans events that entered the reminder window (today .. today + 3 days)
   * and have not been reminded yet. Runs every day at 08:00.
   */
  @Cron(CronExpression.EVERY_DAY_AT_8AM)
  async handleEventReminders(): Promise<void> {
    const today = startOfToday();
    // Compare as date-only strings to avoid timezone shifts on DATE columns.
    const firstDay = toDateOnly(today);
    const lastDay = toDateOnly(addDays(today, EVENT_REMINDER_DAYS));

    const events = await this.eventRepository
      .createQueryBuilder('event')
      .where('event.date BETWEEN :firstDay AND :lastDay', { firstDay, lastDay })
      .andWhere('event.reminderSentAt IS NULL')
      .orderBy('event.date', 'ASC')
      .getMany();

    if (events.length === 0) {
      this.logger.log('Aucun événement à rappeler.');
      return;
    }

    for (const event of events) {
      await this.dispatchIfDue(event);
    }
  }

  /**
   * Sends the reminder right away when the event is already within the
   * reminder window. Used after an event is created so the user does not
   * have to wait for the next scheduled run.
   */
  async dispatchIfDue(event: CustomEvent): Promise<void> {
    if (event.reminderSentAt) return;

    const todayOnly = toDateOnly(startOfToday());
    const eventOnly = toDateOnly(event.date);
    const daysRemaining = daysBetween(todayOnly, eventOnly);

    if (daysRemaining < 0 || daysRemaining > EVENT_REMINDER_DAYS) return;

    await this.sendReminder(event, daysRemaining);
  }

  private async sendReminder(
    event: CustomEvent,
    daysRemaining: number,
  ): Promise<void> {
    // Atomically claim the event so two runners cannot send the same reminder.
    const claim = await this.eventRepository.update(
      { id: event.id, reminderSentAt: IsNull() },
      { reminderSentAt: new Date() },
    );

    if (!claim.affected) return;

    try {
      await this.notificationsService.createEventReminder({
        eventId: event.id,
        eventName: event.name,
        eventDate: toDateOnly(event.date),
        daysRemaining,
        message: buildMessage(event, daysRemaining),
      });
      this.logger.log(
        `Rappel envoyé pour l'événement #${event.id} (${event.name}).`,
      );
    } catch (error) {
      // Release the claim so the next run can retry.
      await this.eventRepository.update(
        { id: event.id },
        { reminderSentAt: null },
      );
      this.logger.error(
        `Impossible d'envoyer le rappel de l'événement #${event.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
