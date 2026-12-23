import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_ENUM =
  "'ACCESS_PRODUCTS_PAGE', 'VIEW_PRODUCT', 'CREATE_PRODUCT', 'UPDATE_PRODUCT', 'DELETE_PRODUCT', 'ACCESS_SUPPLIERS_PAGE', 'VIEW_SUPPLIER', 'CREATE_SUPPLIER', 'UPDATE_SUPPLIER', 'DELETE_SUPPLIER', 'ACCESS_MANUFACTURERS_PAGE', 'VIEW_MANUFACTURER', 'CREATE_MANUFACTURER', 'UPDATE_MANUFACTURER', 'DELETE_MANUFACTURER', 'ACCESS_CONSTRUCTION_SITES_PAGE', 'VIEW_CONSTRUCTION_SITE', 'CREATE_CONSTRUCTION_SITE', 'UPDATE_CONSTRUCTION_SITE', 'DELETE_CONSTRUCTION_SITE', 'ACCESS_FAMILIES_PAGE', 'VIEW_FAMILY', 'CREATE_FAMILY', 'UPDATE_FAMILY', 'DELETE_FAMILY', 'ACCESS_SUBFAMILIES_PAGE', 'VIEW_SUBFAMILY', 'CREATE_SUBFAMILY', 'UPDATE_SUBFAMILY', 'DELETE_SUBFAMILY', 'ACCESS_CATEGORIES_PAGE', 'VIEW_CATEGORY', 'CREATE_CATEGORY', 'UPDATE_CATEGORY', 'DELETE_CATEGORY', 'ACCESS_WAREHOUSES_PAGE', 'VIEW_WAREHOUSE', 'CREATE_WAREHOUSE', 'UPDATE_WAREHOUSE', 'DELETE_WAREHOUSE', 'ACCESS_CALENDAR_PAGE', 'VIEW_CALENDAR', 'CREATE_CALENDAR_EVENT', 'ACCESS_IMPORTS_PAGE', 'VIEW_IMPORT', 'CREATE_IMPORT', 'CONFIRM_IMPORT', 'DENY_IMPORT', 'ACCESS_EXPORTS_PAGE', 'VIEW_EXPORT', 'CREATE_EXPORT', 'CONFIRM_EXPORT', 'DENY_EXPORT', 'ACCESS_REQUESTS_PAGE', 'VIEW_REQUEST', 'CONFIRM_REQUEST', 'DENY_REQUEST', 'ACCESS_RETURNS_PAGE', 'VIEW_RETURN', 'CONFIRM_RETURN', 'DENY_RETURN', 'ACCESS_PENDING_ACCOUNTS_PAGE', 'VIEW_PENDING_ACCOUNT', 'CONFIRM_PENDING_ACCOUNT', 'DELETE_PENDING_ACCOUNT', 'ACCESS_CONFIRMED_ACCOUNTS_PAGE', 'VIEW_CONFIRMED_ACCOUNT', 'UPDATE_CONFIRMED_ACCOUNT', 'DELETE_CONFIRMED_ACCOUNT', 'ACCESS_PASSWORD_RESET_REQUESTS_PAGE', 'CONFIRM_PASSWORD_RESET_REQUEST', 'DENY_PASSWORD_RESET_REQUEST', 'ACCESS_ROLES_PAGE', 'VIEW_ROLE', 'CREATE_ROLE', 'UPDATE_ROLE', 'DELETE_ROLE', 'ACCESS_UNITS_PAGE', 'VIEW_UNIT', 'CREATE_UNIT', 'UPDATE_UNIT', 'DELETE_UNIT', 'ACCESS_NOTIFICATIONS_PAGE', 'VIEW_NOTIFICATION', 'UPDATE_CALENDAR_EVENT', 'DELETE_CALENDAR_EVENT', 'ACCESS_TASKS_PAGE', 'VIEW_TASK', 'CREATE_TASK', 'UPDATE_TASK', 'UPDATE_TASK_STATUS', 'DELETE_TASK', 'ACCESS_TVA_PAGE', 'VIEW_TVA', 'CREATE_TVA', 'UPDATE_TVA', 'DELETE_TVA', 'ACCESS_MOBILE_APP', 'MANAGE_ALL_CONSTRUCTION_SITES', 'ACCESS_PURCHASE_REQUESTS_PAGE', 'VIEW_PURCHASE_REQUEST', 'CREATE_PURCHASE_REQUEST', 'CONFIRM_PURCHASE_REQUEST', 'DENY_PURCHASE_REQUEST'";

const NEW_PERMISSIONS = [
  // Pending product requests
  'ACCESS_PENDING_REQUESTS_PAGE',
  'VIEW_PENDING_REQUEST',
  'CONFIRM_PENDING_REQUEST',
  'DELETE_PENDING_REQUEST',
  // Confirmed product requests
  'ACCESS_CONFIRMED_REQUESTS_PAGE',
  'VIEW_CONFIRMED_REQUEST',
  'CONVERT_CONFIRMED_REQUEST',
  'EXPORT_CONFIRMED_REQUEST',
  // Pending purchase requests
  'ACCESS_PENDING_PURCHASE_REQUESTS_PAGE',
  'VIEW_PENDING_PURCHASE_REQUEST',
  'CREATE_PENDING_PURCHASE_REQUEST',
  'CONFIRM_PENDING_PURCHASE_REQUEST',
  'DELETE_PENDING_PURCHASE_REQUEST',
  // Confirmed purchase requests
  'ACCESS_CONFIRMED_PURCHASE_REQUESTS_PAGE',
  'VIEW_CONFIRMED_PURCHASE_REQUEST',
  'EXPORT_CONFIRMED_PURCHASE_REQUEST',
];

const NEW_ENUM = `${OLD_ENUM}, ${NEW_PERMISSIONS.map(
  (p) => `'${p}'`,
).join(', ')}`;

// Existing unsplit permissions mapped to their pending/confirmed counterparts
// so custom roles do not lose access when the migration runs.
const LEGACY_PERMISSION_MAPPINGS: { from: string; to: string[] }[] = [
  {
    from: 'ACCESS_REQUESTS_PAGE',
    to: [
      'ACCESS_PENDING_REQUESTS_PAGE',
      'ACCESS_CONFIRMED_REQUESTS_PAGE',
      'CONVERT_CONFIRMED_REQUEST',
      'EXPORT_CONFIRMED_REQUEST',
    ],
  },
  {
    from: 'VIEW_REQUEST',
    to: ['VIEW_PENDING_REQUEST', 'VIEW_CONFIRMED_REQUEST'],
  },
  { from: 'CONFIRM_REQUEST', to: ['CONFIRM_PENDING_REQUEST'] },
  { from: 'DENY_REQUEST', to: ['DELETE_PENDING_REQUEST'] },
  {
    from: 'ACCESS_PURCHASE_REQUESTS_PAGE',
    to: [
      'ACCESS_PENDING_PURCHASE_REQUESTS_PAGE',
      'ACCESS_CONFIRMED_PURCHASE_REQUESTS_PAGE',
      'EXPORT_CONFIRMED_PURCHASE_REQUEST',
    ],
  },
  {
    from: 'VIEW_PURCHASE_REQUEST',
    to: ['VIEW_PENDING_PURCHASE_REQUEST', 'VIEW_CONFIRMED_PURCHASE_REQUEST'],
  },
  {
    from: 'CREATE_PURCHASE_REQUEST',
    to: ['CREATE_PENDING_PURCHASE_REQUEST'],
  },
  {
    from: 'CONFIRM_PURCHASE_REQUEST',
    to: ['CONFIRM_PENDING_PURCHASE_REQUEST'],
  },
  {
    from: 'DENY_PURCHASE_REQUEST',
    to: ['DELETE_PENDING_PURCHASE_REQUEST'],
  },
];

export class AddPendingConfirmedRequestPermissions1800000019000
  implements MigrationInterface
{
  name = 'AddPendingConfirmedRequestPermissions1800000019000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum (${NEW_ENUM}) NOT NULL`,
    );

    const roles: Array<{ id: number; name: string }> = await queryRunner.query(
      `SELECT \`id\`, \`name\` FROM \`roles\``,
    );
    const existing: Array<{ roleId: number; name: string }> =
      await queryRunner.query(
        `SELECT \`roleId\`, \`name\` FROM \`permissions\``,
      );

    const permissionsByRole = new Map<number, Set<string>>();
    for (const row of existing) {
      const set = permissionsByRole.get(Number(row.roleId)) ?? new Set();
      set.add(row.name);
      permissionsByRole.set(Number(row.roleId), set);
    }

    for (const role of roles) {
      const roleId = Number(role.id);
      const current = permissionsByRole.get(roleId) ?? new Set<string>();
      const toAdd = new Set<string>();

      if (role.name === 'Super admin') {
        for (const permission of NEW_PERMISSIONS) {
          toAdd.add(permission);
        }
      }

      for (const mapping of LEGACY_PERMISSION_MAPPINGS) {
        if (current.has(mapping.from)) {
          for (const permission of mapping.to) {
            toAdd.add(permission);
          }
        }
      }

      for (const permission of toAdd) {
        if (current.has(permission)) continue;
        await queryRunner.query(
          `INSERT INTO \`permissions\` (\`name\`, \`roleId\`) VALUES (?, ?)`,
          [permission, roleId],
        );
        current.add(permission);
      }
      permissionsByRole.set(roleId, current);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`permissions\` WHERE \`name\` IN (${NEW_PERMISSIONS.map(
        (p) => `'${p}'`,
      ).join(', ')})`,
    );
    await queryRunner.query(
      `ALTER TABLE \`permissions\` MODIFY COLUMN \`name\` enum (${OLD_ENUM}) NOT NULL`,
    );
  }
}
