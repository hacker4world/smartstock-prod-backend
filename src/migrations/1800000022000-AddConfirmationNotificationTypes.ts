import { MigrationInterface, QueryRunner } from 'typeorm';

const NOTIFICATION_TYPES = [
  'new-account',
  'new-import',
  'new-export',
  'new-request',
  'new-return',
  'stock-alert',
  'event-reminder',
  'task-completed',
  'import-confirmed',
  'export-confirmed',
  'purchase-request-confirmed',
  'request-confirmed',
  'return-confirmed',
];

const PREVIOUS_NOTIFICATION_TYPES = [
  'new-account',
  'new-import',
  'new-export',
  'new-request',
  'new-return',
  'stock-alert',
  'event-reminder',
  'task-completed',
];

const CONFIRMATION_TYPES = NOTIFICATION_TYPES.filter(
  (type) => !PREVIOUS_NOTIFICATION_TYPES.includes(type),
);

/**
 * Adds the confirmation notification types (import, export, purchase request,
 * product request and product return) to the `notifications.type` enum.
 */
export class AddConfirmationNotificationTypes1800000022000
  implements MigrationInterface
{
  name = 'AddConfirmationNotificationTypes1800000022000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`notifications\` MODIFY \`type\` enum(${NOTIFICATION_TYPES.map(
        (type) => `'${type}'`,
      ).join(', ')}) NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Existing rows of the new types would block the enum narrowing below.
    await queryRunner.query(
      `DELETE FROM \`notifications\` WHERE \`type\` IN (${CONFIRMATION_TYPES.map(
        (type) => `'${type}'`,
      ).join(', ')})`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notifications\` MODIFY \`type\` enum(${PREVIOUS_NOTIFICATION_TYPES.map(
        (type) => `'${type}'`,
      ).join(', ')}) NOT NULL`,
    );
  }
}
