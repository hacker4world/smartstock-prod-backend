import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `task-completed` notification type to the `notifications.type`
 * enum. The enum was never widened when task completion notifications were
 * introduced, so MySQL (non-strict mode) stored them as the empty enum value
 * `''`, which crashed the notifications page when it looked up the type.
 *
 * Existing empty rows are repaired at the same time.
 */
export class AddTaskCompletedNotificationType1800000002000
  implements MigrationInterface
{
  name = 'AddTaskCompletedNotificationType1800000002000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`notifications\` MODIFY \`type\` enum('new-account', 'new-import', 'new-export', 'new-request', 'new-return', 'stock-alert', 'event-reminder', 'task-completed') NOT NULL`,
    );
    // Task completion notifications created before this migration were stored
    // as the empty enum value.
    await queryRunner.query(
      `UPDATE \`notifications\` SET \`type\` = 'task-completed' WHERE \`type\` = ''`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Existing rows of this type would block the enum narrowing below.
    await queryRunner.query(
      `DELETE FROM \`notifications\` WHERE \`type\` = 'task-completed'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notifications\` MODIFY \`type\` enum('new-account', 'new-import', 'new-export', 'new-request', 'new-return', 'stock-alert', 'event-reminder') NOT NULL`,
    );
  }
}
