import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Role } from '../roles-module/entities/Role.entity';
import { Permission } from '../roles-module/entities/Permission.entity';
import { PermissionName } from '../roles-module/permission.enum';
import { Account } from '../accounts-module/entities/account.entity';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);

  const roleRepository = app.get<Repository<Role>>(getRepositoryToken(Role));
  const permissionRepository = app.get<Repository<Permission>>(
    getRepositoryToken(Permission),
  );
  const accountRepository = app.get<Repository<Account>>(
    getRepositoryToken(Account),
  );

  // 1. Create "Super admin" role with all permissions if it doesn't exist
  const existingRole = await roleRepository.findOne({
    where: { name: 'Super admin' },
  });

  let superAdminRole: Role;
  if (!existingRole) {
    superAdminRole = roleRepository.create({ name: 'Super admin' });
    superAdminRole = await roleRepository.save(superAdminRole);

    // Assign all permissions to the Super admin role
    const allPermissionNames = Object.values(PermissionName);
    const permissionEntities = allPermissionNames.map((name) =>
      permissionRepository.create({ name, role: { id: superAdminRole.id } }),
    );
    await permissionRepository.save(permissionEntities);

    console.log(
      `✅ Role "Super admin" created with ${allPermissionNames.length} permissions.`,
    );
  } else {
    superAdminRole = existingRole;
    const allPermissionNames = Object.values(PermissionName);
    const existingPermissions = await permissionRepository.find({
      where: { role: { id: superAdminRole.id } },
    });
    const existingNames = new Set(existingPermissions.map((p) => p.name));
    const missingPermissions = allPermissionNames.filter(
      (name) => !existingNames.has(name),
    );

    if (missingPermissions.length > 0) {
      const permissionEntities = missingPermissions.map((name) =>
        permissionRepository.create({ name, role: { id: superAdminRole.id } }),
      );
      await permissionRepository.save(permissionEntities);
      console.log(
        `✅ Added ${missingPermissions.length} missing permission(s) to "Super admin": ${missingPermissions.join(', ')}`,
      );
    } else {
      console.log(`ℹ️  Role "Super admin" already exists with all permissions.`);
    }
  }

  // 2. Create admin account if it doesn't exist
  const adminUsername = 'admin@smartstock.com';
  const adminPassword = '3z8T4J69Vtr4CLiF'; // 8 numbers as requested

  const existingAccount = await accountRepository.findOne({
    where: { username: adminUsername },
  });

  if (!existingAccount) {
    const hashedPassword = await bcrypt.hash(adminPassword, 10);
    const adminAccount = accountRepository.create({
      username: adminUsername,
      password: hashedPassword,
      firstname: 'Admin',
      lastname: 'Smartstock',
      role: superAdminRole,
      confirmed: true
    });
    await accountRepository.save(adminAccount);

    console.log(
      `✅ Admin account created: ${adminUsername} (password: ${adminPassword})`,
    );
  } else {
    console.log(`ℹ️  Admin account already exists: ${adminUsername}`);
  }

  await app.close();
  console.log('💉 Inject-admin complete!');
  process.exit(0);
}

bootstrap();
