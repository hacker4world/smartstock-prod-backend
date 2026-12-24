import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_PERMISSION = 'RECEIVE_NOTIFICATIONS';
const REMOVED_PERMISSIONS = [
  'ACCESS_NOTIFICATIONS_PAGE',
  'VIEW_NOTIFICATION',
] as const;

function parseEnumValues(columnType: string): string[] {
  return columnType
    .slice(columnType.indexOf('(') + 1, columnType.lastIndexOf(')'))
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Keeps a single notification permission: RECEIVE_NOTIFICATIONS (granted to
 * every role that previously had a notification permission, including Super
 * admin). Removes the legacy ACCESS_NOTIFICATIONS_PAGE and VIEW_NOTIFICATION
 * permissions, and creates the per-account `user_notifications` inbox table
 * fed by the BullMQ distribution worker.
 */
export class AddReceiveNotificationsPermission1800000020000
  implements MigrationInterface
{
  name = 'AddReceiveNotificationsPermission1800000020000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns: Array<{ Type?: string; type?: string }> =
      await queryRunner.query(
        `SHOW COLUMNS FROM \`permissions\` LIKE 'name'`,
      );
    const currentType = columns[0]?.Type ?? columns[0]?.type;
    const enumValues = currentType ? parseEnumValues(currentType) : [];
    const removedSqlList = REMOVED_PERMISSIONS.map((name) => `'${name}'`).join(
      ', ',
    );

    // Add the new permission before transferring existing role grants.
    if (currentType && !enumValues.includes(`'${NEW_PERMISSION}'`)) {
      await queryRunner.query(
        `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum(${[
          ...enumValues,
          `'${NEW_PERMISSION}'`,
        ].join(', ')}) NOT NULL`,
      );
    }

    // Preserve notification access for Super admin and every role that used
    // one of the legacy notification permissions.
    await queryRunner.query(
      `INSERT INTO \`permissions\` (\`name\`, \`roleId\`)
       SELECT '${NEW_PERMISSION}', \`roles\`.\`id\`
       FROM \`roles\`
       WHERE (
         \`roles\`.\`name\` = 'Super admin'
         OR EXISTS (
           SELECT 1 FROM \`permissions\`
           WHERE \`permissions\`.\`roleId\` = \`roles\`.\`id\`
             AND \`permissions\`.\`name\` IN (${removedSqlList})
         )
       )
       AND NOT EXISTS (
         SELECT 1 FROM \`permissions\`
         WHERE \`permissions\`.\`roleId\` = \`roles\`.\`id\`
           AND \`permissions\`.\`name\` = '${NEW_PERMISSION}'
       )`,
    );

    // Remove legacy grants before narrowing the enum so MySQL never truncates
    // existing rows.
    await queryRunner.query(
      `DELETE FROM \`permissions\`
       WHERE \`name\` IN (${removedSqlList})`,
    );

    if (currentType) {
      const finalValues = enumValues.filter(
        (value) =>
          !REMOVED_PERMISSIONS.some((removed) => value === `'${removed}'`),
      );
      if (!finalValues.includes(`'${NEW_PERMISSION}'`)) {
        finalValues.push(`'${NEW_PERMISSION}'`);
      }

      if (finalValues.join(',') !== enumValues.join(',')) {
        await queryRunner.query(
          `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum(${finalValues.join(', ')}) NOT NULL`,
        );
      }
    }

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`user_notifications\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`accountId\` int NOT NULL,
        \`notificationId\` int NOT NULL,
        \`isSeen\` tinyint NOT NULL DEFAULT 0,
        \`seenAt\` datetime(6) NULL,
        \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`UQ_user_notifications_account_notification\` (\`accountId\`, \`notificationId\`),
        INDEX \`IDX_user_notifications_account_seen\` (\`accountId\`, \`isSeen\`),
        CONSTRAINT \`FK_user_notifications_account\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT \`FK_user_notifications_notification\` FOREIGN KEY (\`notificationId\`) REFERENCES \`notifications\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
      ) ENGINE=InnoDB`,
    );

    const actorColumns: Array<{ Field?: string }> = await queryRunner.query(
      `SHOW COLUMNS FROM \`notifications\` LIKE 'actorAccountId'`,
    );
    if (actorColumns.length === 0) {
      await queryRunner.query(
        `ALTER TABLE \`notifications\` ADD \`actorAccountId\` int NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const actorColumns: Array<{ Field?: string }> = await queryRunner.query(
      `SHOW COLUMNS FROM \`notifications\` LIKE 'actorAccountId'`,
    );
    if (actorColumns.length > 0) {
      await queryRunner.query(
        `ALTER TABLE \`notifications\` DROP COLUMN \`actorAccountId\``,
      );
    }

    await queryRunner.query(`DROP TABLE IF EXISTS \`user_notifications\``);

    const columns: Array<{ Type?: string; type?: string }> =
      await queryRunner.query(
        `SHOW COLUMNS FROM \`permissions\` LIKE 'name'`,
      );
    const currentType = columns[0]?.Type ?? columns[0]?.type;
    if (!currentType) return;

    const enumValues = parseEnumValues(currentType);
    const valuesWithLegacy = [...enumValues];
    for (const removed of REMOVED_PERMISSIONS) {
      if (!valuesWithLegacy.includes(`'${removed}'`)) {
        valuesWithLegacy.push(`'${removed}'`);
      }
    }
    if (valuesWithLegacy.join(',') !== enumValues.join(',')) {
      await queryRunner.query(
        `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum(${valuesWithLegacy.join(', ')}) NOT NULL`,
      );
    }

    for (const restored of REMOVED_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO \`permissions\` (\`name\`, \`roleId\`)
         SELECT '${restored}', \`permissions\`.\`roleId\`
         FROM \`permissions\`
         WHERE \`permissions\`.\`name\` = '${NEW_PERMISSION}'
           AND NOT EXISTS (
             SELECT 1 FROM \`permissions\` existing
             WHERE \`existing\`.\`roleId\` = \`permissions\`.\`roleId\`
               AND \`existing\`.\`name\` = '${restored}'
           )`,
      );
    }

    await queryRunner.query(
      `DELETE FROM \`permissions\` WHERE \`name\` = '${NEW_PERMISSION}'`,
    );

    const finalValues = parseEnumValues(currentType).filter(
      (value) => value !== `'${NEW_PERMISSION}'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum(${finalValues.join(', ')}) NOT NULL`,
    );
  }
}
