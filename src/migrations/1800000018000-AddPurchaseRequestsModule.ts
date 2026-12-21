import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_ENUM =
  "'ACCESS_PRODUCTS_PAGE', 'VIEW_PRODUCT', 'CREATE_PRODUCT', 'UPDATE_PRODUCT', 'DELETE_PRODUCT', 'ACCESS_SUPPLIERS_PAGE', 'VIEW_SUPPLIER', 'CREATE_SUPPLIER', 'UPDATE_SUPPLIER', 'DELETE_SUPPLIER', 'ACCESS_MANUFACTURERS_PAGE', 'VIEW_MANUFACTURER', 'CREATE_MANUFACTURER', 'UPDATE_MANUFACTURER', 'DELETE_MANUFACTURER', 'ACCESS_CONSTRUCTION_SITES_PAGE', 'VIEW_CONSTRUCTION_SITE', 'CREATE_CONSTRUCTION_SITE', 'UPDATE_CONSTRUCTION_SITE', 'DELETE_CONSTRUCTION_SITE', 'ACCESS_FAMILIES_PAGE', 'VIEW_FAMILY', 'CREATE_FAMILY', 'UPDATE_FAMILY', 'DELETE_FAMILY', 'ACCESS_SUBFAMILIES_PAGE', 'VIEW_SUBFAMILY', 'CREATE_SUBFAMILY', 'UPDATE_SUBFAMILY', 'DELETE_SUBFAMILY', 'ACCESS_CATEGORIES_PAGE', 'VIEW_CATEGORY', 'CREATE_CATEGORY', 'UPDATE_CATEGORY', 'DELETE_CATEGORY', 'ACCESS_WAREHOUSES_PAGE', 'VIEW_WAREHOUSE', 'CREATE_WAREHOUSE', 'UPDATE_WAREHOUSE', 'DELETE_WAREHOUSE', 'ACCESS_CALENDAR_PAGE', 'VIEW_CALENDAR', 'CREATE_CALENDAR_EVENT', 'ACCESS_IMPORTS_PAGE', 'VIEW_IMPORT', 'CREATE_IMPORT', 'CONFIRM_IMPORT', 'DENY_IMPORT', 'ACCESS_EXPORTS_PAGE', 'VIEW_EXPORT', 'CREATE_EXPORT', 'CONFIRM_EXPORT', 'DENY_EXPORT', 'ACCESS_REQUESTS_PAGE', 'VIEW_REQUEST', 'CONFIRM_REQUEST', 'DENY_REQUEST', 'ACCESS_RETURNS_PAGE', 'VIEW_RETURN', 'CONFIRM_RETURN', 'DENY_RETURN', 'ACCESS_PENDING_ACCOUNTS_PAGE', 'VIEW_PENDING_ACCOUNT', 'CONFIRM_PENDING_ACCOUNT', 'DELETE_PENDING_ACCOUNT', 'ACCESS_CONFIRMED_ACCOUNTS_PAGE', 'VIEW_CONFIRMED_ACCOUNT', 'UPDATE_CONFIRMED_ACCOUNT', 'DELETE_CONFIRMED_ACCOUNT', 'ACCESS_ROLES_PAGE', 'VIEW_ROLE', 'CREATE_ROLE', 'UPDATE_ROLE', 'DELETE_ROLE', 'ACCESS_UNITS_PAGE', 'VIEW_UNIT', 'CREATE_UNIT', 'UPDATE_UNIT', 'DELETE_UNIT', 'ACCESS_NOTIFICATIONS_PAGE', 'VIEW_NOTIFICATION', 'UPDATE_CALENDAR_EVENT', 'DELETE_CALENDAR_EVENT', 'ACCESS_TASKS_PAGE', 'VIEW_TASK', 'CREATE_TASK', 'UPDATE_TASK_STATUS', 'DELETE_TASK', 'ACCESS_MOBILE_APP', 'MANAGE_ALL_CONSTRUCTION_SITES', 'UPDATE_TASK', 'ACCESS_TVA_PAGE', 'VIEW_TVA', 'CREATE_TVA', 'UPDATE_TVA', 'DELETE_TVA', 'ACCESS_PASSWORD_RESET_REQUESTS_PAGE', 'CONFIRM_PASSWORD_RESET_REQUEST', 'DENY_PASSWORD_RESET_REQUEST'";

const PURCHASE_REQUEST_PERMISSIONS = [
  'ACCESS_PURCHASE_REQUESTS_PAGE',
  'VIEW_PURCHASE_REQUEST',
  'CREATE_PURCHASE_REQUEST',
  'CONFIRM_PURCHASE_REQUEST',
  'DENY_PURCHASE_REQUEST',
];

const NEW_ENUM = `${OLD_ENUM}, ${PURCHASE_REQUEST_PERMISSIONS.map(
  (p) => `'${p}'`,
).join(', ')}`;

export class AddPurchaseRequestsModule1800000018000
  implements MigrationInterface
{
  name = 'AddPurchaseRequestsModule1800000018000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`purchase_requests\` (\`id\` int NOT NULL AUTO_INCREMENT, \`date\` date NOT NULL, \`observation\` varchar(500) NULL, \`confirmed\` tinyint NOT NULL DEFAULT 0, \`demandeAchat\` varchar(255) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`purchase_request_items\` (\`id\` int NOT NULL AUTO_INCREMENT, \`desiredStock\` decimal(12,2) NOT NULL, \`productId\` int NOT NULL, \`purchaseRequestId\` int NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_purchase_request_items_product\` (\`productId\`), INDEX \`IDX_purchase_request_items_request\` (\`purchaseRequestId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );

    // Add foreign keys only when they are not already present (synchronize may
    // have created the tables beforehand).
    const itemFks = await queryRunner.query(
      `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'purchase_request_items'
         AND REFERENCED_TABLE_NAME IS NOT NULL`,
    );
    if (!itemFks.some((fk: any) => fk.CONSTRAINT_NAME === 'FK_purchase_request_items_product')) {
      await queryRunner.query(
        `ALTER TABLE \`purchase_request_items\` ADD CONSTRAINT \`FK_purchase_request_items_product\` FOREIGN KEY (\`productId\`) REFERENCES \`products\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
      );
    }
    if (!itemFks.some((fk: any) => fk.CONSTRAINT_NAME === 'FK_purchase_request_items_request')) {
      await queryRunner.query(
        `ALTER TABLE \`purchase_request_items\` ADD CONSTRAINT \`FK_purchase_request_items_request\` FOREIGN KEY (\`purchaseRequestId\`) REFERENCES \`purchase_requests\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum (${NEW_ENUM}) NOT NULL`,
    );

    // Grant the new permissions to the seeded "Super admin" role.
    for (const permission of PURCHASE_REQUEST_PERMISSIONS) {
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
      `DELETE FROM \`permissions\` WHERE \`name\` IN (${PURCHASE_REQUEST_PERMISSIONS.map(
        (p) => `'${p}'`,
      ).join(', ')})`,
    );
    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum (${OLD_ENUM}) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`purchase_request_items\` DROP FOREIGN KEY \`FK_purchase_request_items_request\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`purchase_request_items\` DROP FOREIGN KEY \`FK_purchase_request_items_product\``,
    );
    await queryRunner.query(`DROP TABLE \`purchase_request_items\``);
    await queryRunner.query(`DROP TABLE \`purchase_requests\``);
  }
}
