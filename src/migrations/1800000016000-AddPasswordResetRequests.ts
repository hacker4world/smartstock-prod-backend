import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_ENUM =
  "'ACCESS_PRODUCTS_PAGE', 'VIEW_PRODUCT', 'CREATE_PRODUCT', 'UPDATE_PRODUCT', 'DELETE_PRODUCT', 'ACCESS_SUPPLIERS_PAGE', 'VIEW_SUPPLIER', 'CREATE_SUPPLIER', 'UPDATE_SUPPLIER', 'DELETE_SUPPLIER', 'ACCESS_MANUFACTURERS_PAGE', 'VIEW_MANUFACTURER', 'CREATE_MANUFACTURER', 'UPDATE_MANUFACTURER', 'DELETE_MANUFACTURER', 'ACCESS_CONSTRUCTION_SITES_PAGE', 'VIEW_CONSTRUCTION_SITE', 'CREATE_CONSTRUCTION_SITE', 'UPDATE_CONSTRUCTION_SITE', 'DELETE_CONSTRUCTION_SITE', 'ACCESS_FAMILIES_PAGE', 'VIEW_FAMILY', 'CREATE_FAMILY', 'UPDATE_FAMILY', 'DELETE_FAMILY', 'ACCESS_SUBFAMILIES_PAGE', 'VIEW_SUBFAMILY', 'CREATE_SUBFAMILY', 'UPDATE_SUBFAMILY', 'DELETE_SUBFAMILY', 'ACCESS_CATEGORIES_PAGE', 'VIEW_CATEGORY', 'CREATE_CATEGORY', 'UPDATE_CATEGORY', 'DELETE_CATEGORY', 'ACCESS_WAREHOUSES_PAGE', 'VIEW_WAREHOUSE', 'CREATE_WAREHOUSE', 'UPDATE_WAREHOUSE', 'DELETE_WAREHOUSE', 'ACCESS_CALENDAR_PAGE', 'VIEW_CALENDAR', 'CREATE_CALENDAR_EVENT', 'ACCESS_IMPORTS_PAGE', 'VIEW_IMPORT', 'CREATE_IMPORT', 'CONFIRM_IMPORT', 'DENY_IMPORT', 'ACCESS_EXPORTS_PAGE', 'VIEW_EXPORT', 'CREATE_EXPORT', 'CONFIRM_EXPORT', 'DENY_EXPORT', 'ACCESS_REQUESTS_PAGE', 'VIEW_REQUEST', 'CONFIRM_REQUEST', 'DENY_REQUEST', 'ACCESS_RETURNS_PAGE', 'VIEW_RETURN', 'CONFIRM_RETURN', 'DENY_RETURN', 'ACCESS_PENDING_ACCOUNTS_PAGE', 'VIEW_PENDING_ACCOUNT', 'CONFIRM_PENDING_ACCOUNT', 'DELETE_PENDING_ACCOUNT', 'ACCESS_CONFIRMED_ACCOUNTS_PAGE', 'VIEW_CONFIRMED_ACCOUNT', 'UPDATE_CONFIRMED_ACCOUNT', 'DELETE_CONFIRMED_ACCOUNT', 'ACCESS_ROLES_PAGE', 'VIEW_ROLE', 'CREATE_ROLE', 'UPDATE_ROLE', 'DELETE_ROLE', 'ACCESS_UNITS_PAGE', 'VIEW_UNIT', 'CREATE_UNIT', 'UPDATE_UNIT', 'DELETE_UNIT', 'ACCESS_NOTIFICATIONS_PAGE', 'VIEW_NOTIFICATION', 'UPDATE_CALENDAR_EVENT', 'DELETE_CALENDAR_EVENT', 'ACCESS_TASKS_PAGE', 'VIEW_TASK', 'CREATE_TASK', 'UPDATE_TASK_STATUS', 'DELETE_TASK', 'ACCESS_MOBILE_APP', 'MANAGE_ALL_CONSTRUCTION_SITES', 'UPDATE_TASK', 'ACCESS_TVA_PAGE', 'VIEW_TVA', 'CREATE_TVA', 'UPDATE_TVA', 'DELETE_TVA'";

const PASSWORD_RESET_PERMISSIONS = [
  'ACCESS_PASSWORD_RESET_REQUESTS_PAGE',
  'CONFIRM_PASSWORD_RESET_REQUEST',
  'DENY_PASSWORD_RESET_REQUEST',
];

const NEW_ENUM = `${OLD_ENUM}, ${PASSWORD_RESET_PERMISSIONS.map((p) => `'${p}'`).join(', ')}`;

export class AddPasswordResetRequests1800000016000
  implements MigrationInterface
{
  name = 'AddPasswordResetRequests1800000016000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`password_reset_requests\` (\`id\` int NOT NULL AUTO_INCREMENT, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`valid\` tinyint NOT NULL DEFAULT 1, \`accountId\` int NOT NULL, INDEX \`IDX_password_reset_requests_account\` (\`accountId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`password_reset_requests\` ADD CONSTRAINT \`FK_password_reset_requests_account\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum (${NEW_ENUM}) NOT NULL`,
    );

    // Grant the new permissions to the seeded "Super admin" role.
    for (const permission of PASSWORD_RESET_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO \`permissions\` (\`name\`, \`roleId\`)
         SELECT '${permission}', \`roles\`.\`id\`
         FROM \`roles\`
         WHERE \`roles\`.\`name\` = 'Super admin'
           AND NOT EXISTS (
             SELECT 1 FROM \`permissions\`
             WHERE \`permissions\`.\`roleId\` = \`roles\`.\`id\`
               AND \`permissions\`.\`name\` = '${permission}'
           )`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`permissions\` WHERE \`name\` IN (${PASSWORD_RESET_PERMISSIONS.map((p) => `'${p}'`).join(', ')})`,
    );
    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum (${OLD_ENUM}) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`password_reset_requests\` DROP FOREIGN KEY \`FK_password_reset_requests_account\``,
    );
    await queryRunner.query(`DROP TABLE \`password_reset_requests\``);
  }
}
