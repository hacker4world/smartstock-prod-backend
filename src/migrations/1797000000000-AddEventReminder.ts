import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEventReminder1797000000000 implements MigrationInterface {
  name = 'AddEventReminder1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`calendar_events\` ADD \`reminderSentAt\` datetime(6) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notifications\` MODIFY \`type\` enum('new-account', 'new-import', 'new-export', 'new-request', 'new-return', 'stock-alert', 'event-reminder') NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Existing rows of this type would block the enum narrowing below.
    await queryRunner.query(
      `DELETE FROM \`notifications\` WHERE \`type\` = 'event-reminder'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notifications\` MODIFY \`type\` enum('new-account', 'new-import', 'new-export', 'new-request', 'new-return', 'stock-alert') NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`calendar_events\` DROP COLUMN \`reminderSentAt\``,
    );
  }
}
