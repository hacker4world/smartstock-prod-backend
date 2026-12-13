import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Replaces the shared `notifications.isRead` flag with a per-account
 * `notification_seen` table.
 *
 * The system starts fresh: every existing notification is deleted so users do
 * not receive badges for history that predates this feature.
 */
export class AddNotificationSeen1800000000000 implements MigrationInterface {
  name = 'AddNotificationSeen1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`notification_seen\` (
        \`notificationId\` int NOT NULL,
        \`accountId\` int NOT NULL,
        \`seenAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        INDEX \`IDX_notification_seen_accountId\` (\`accountId\`),
        PRIMARY KEY (\`notificationId\`, \`accountId\`)
      ) ENGINE=InnoDB`,
    );

    // Fresh start: drop the old global read state and its history.
    await queryRunner.query(`DELETE FROM \`notifications\``);

    await queryRunner.query(
      `ALTER TABLE \`notifications\` DROP COLUMN \`isRead\``,
    );

    await queryRunner.query(
      `ALTER TABLE \`notification_seen\` ADD CONSTRAINT \`FK_notification_seen_notification\` FOREIGN KEY (\`notificationId\`) REFERENCES \`notifications\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notification_seen\` ADD CONSTRAINT \`FK_notification_seen_account\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`notification_seen\` DROP FOREIGN KEY \`FK_notification_seen_account\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`notification_seen\` DROP FOREIGN KEY \`FK_notification_seen_notification\``,
    );
    await queryRunner.query(`DROP TABLE \`notification_seen\``);
    await queryRunner.query(
      `ALTER TABLE \`notifications\` ADD \`isRead\` tinyint NOT NULL DEFAULT 0`,
    );
  }
}
