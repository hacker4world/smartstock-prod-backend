import { ForbiddenException } from '@nestjs/common';
import { Account } from '../../accounts-module/entities/account.entity';
import { PermissionName } from '../../roles-module/permission.enum';

export function hasPermission(
  account: Account | undefined,
  permission: PermissionName,
): boolean {
  return Boolean(
    account?.role?.permissions?.some((p) => p.name === permission),
  );
}

/**
 * Assert that the authenticated account owns one of the given permissions.
 * Used on shared endpoints (list/detail) where the required permission depends
 * on the pending/confirmed status of the data being accessed.
 */
export function assertPermission(
  account: Account | undefined,
  ...permissions: PermissionName[]
): void {
  const allowed = permissions.some((permission) =>
    hasPermission(account, permission),
  );
  if (!allowed) {
    throw new ForbiddenException(
      "Vous n'avez pas la permission requise pour accéder à cette ressource.",
    );
  }
}
