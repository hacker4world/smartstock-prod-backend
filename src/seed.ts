import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Role } from './roles-module/entities/Role.entity';
import { Permission } from './roles-module/entities/Permission.entity';
import { Account } from './accounts-module/entities/account.entity';
import { PermissionName } from './roles-module/permission.enum';
import { Product } from './product-module/entities/product.entity';
import { ProductWarehouse } from './product-module/entities/product-warehouse.entity';
import { Unit } from './configuration-module/entities/unit.entity';
import { Warehouse } from './configuration-module/entities/warehouse.entity';
import { Category } from './classification-module/entities/category.entity';
import { Family } from './classification-module/entities/family.entity';
import { Subfamily } from './classification-module/entities/subfamily.entity';
import { Supplier } from './supplier-manufacturer-module/entities/supplier.entity';
import { Manufacturer } from './supplier-manufacturer-module/entities/manufacturer.entity';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);

  const roleRepository = app.get<Repository<Role>>(getRepositoryToken(Role));
  const permissionRepository = app.get<Repository<Permission>>(
    getRepositoryToken(Permission),
  );
  const accountRepository = app.get<Repository<Account>>(
    getRepositoryToken(Account),
  );
  const productRepository = app.get<Repository<Product>>(
    getRepositoryToken(Product),
  );
  const unitRepository = app.get<Repository<Unit>>(getRepositoryToken(Unit));
  const warehouseRepository = app.get<Repository<Warehouse>>(
    getRepositoryToken(Warehouse),
  );
  const familyRepository = app.get<Repository<Family>>(
    getRepositoryToken(Family),
  );
  const subfamilyRepository = app.get<Repository<Subfamily>>(
    getRepositoryToken(Subfamily),
  );
  const categoryRepository = app.get<Repository<Category>>(
    getRepositoryToken(Category),
  );
  const supplierRepository = app.get<Repository<Supplier>>(
    getRepositoryToken(Supplier),
  );
  const manufacturerRepository = app.get<Repository<Manufacturer>>(
    getRepositoryToken(Manufacturer),
  );
  // Split pending/confirmed request permissions that must always be granted to
  // the Super admin role (kept explicit in addition to the full enum backfill).
  const pendingConfirmedRequestPermissions: PermissionName[] = [
    PermissionName.ACCESS_PENDING_REQUESTS_PAGE,
    PermissionName.VIEW_PENDING_REQUEST,
    PermissionName.CONFIRM_PENDING_REQUEST,
    PermissionName.DELETE_PENDING_REQUEST,
    PermissionName.ACCESS_CONFIRMED_REQUESTS_PAGE,
    PermissionName.VIEW_CONFIRMED_REQUEST,
    PermissionName.CONVERT_CONFIRMED_REQUEST,
    PermissionName.EXPORT_CONFIRMED_REQUEST,
    PermissionName.ACCESS_PENDING_PURCHASE_REQUESTS_PAGE,
    PermissionName.VIEW_PENDING_PURCHASE_REQUEST,
    PermissionName.CREATE_PENDING_PURCHASE_REQUEST,
    PermissionName.CONFIRM_PENDING_PURCHASE_REQUEST,
    PermissionName.DELETE_PENDING_PURCHASE_REQUEST,
    PermissionName.ACCESS_CONFIRMED_PURCHASE_REQUESTS_PAGE,
    PermissionName.VIEW_CONFIRMED_PURCHASE_REQUEST,
    PermissionName.EXPORT_CONFIRMED_PURCHASE_REQUEST,
  ];
  // Explicitly ensure the Super admin receives event notifications.
  const notificationPermissions: PermissionName[] = [
    PermissionName.RECEIVE_NOTIFICATIONS,
  ];

  // ── Create "Super admin" role with all permissions ──
  let superAdminRole = await roleRepository.findOne({
    where: { name: 'Super admin' },
  });

  if (!superAdminRole) {
    superAdminRole = roleRepository.create({ name: 'Super admin' });
    superAdminRole = await roleRepository.save(superAdminRole);

    const allPermissionNames = Array.from(
      new Set([
        ...Object.values(PermissionName),
        ...pendingConfirmedRequestPermissions,
        ...notificationPermissions,
      ]),
    );
    const permissionEntities = allPermissionNames.map((name) =>
      permissionRepository.create({ name, role: { id: superAdminRole!.id } }),
    );
    await permissionRepository.save(permissionEntities);

    console.log(
      `✅ Role "Super admin" created with ${allPermissionNames.length} permissions.`,
    );
  } else {
    // ── Backfill any permissions missing from the existing Super admin role ──
    const allPermissionNames = Array.from(
      new Set([
        ...Object.values(PermissionName),
        ...pendingConfirmedRequestPermissions,
        ...notificationPermissions,
      ]),
    );
    const existingPermissions = await permissionRepository.find({
      where: { role: { id: superAdminRole!.id } },
    });
    const existingNames = new Set(existingPermissions.map((p) => p.name));

    const missingPermissions = allPermissionNames.filter(
      (name) => !existingNames.has(name),
    );

    if (missingPermissions.length > 0) {
      const permissionEntities = missingPermissions.map((name) =>
        permissionRepository.create({ name, role: { id: superAdminRole!.id } }),
      );
      await permissionRepository.save(permissionEntities);
      console.log(
        `✅ Added ${missingPermissions.length} missing permission(s) to "Super admin": ${missingPermissions.join(', ')}`,
      );
    } else {
      console.log(
        'ℹ️  Role "Super admin" already exists with all permissions, skipping.',
      );
    }
  }

  // ── Create super admin account ──
  const existingAccount = await accountRepository.findOne({
    where: { username: 'superadmin' },
  });

  if (!existingAccount) {
    const hashedPassword = await bcrypt.hash('admin123', 10);
    const superAdminAccount = accountRepository.create({
      firstname: 'Super',
      lastname: 'Admin',
      username: 'superadmin',
      password: hashedPassword,
      confirmed: true,
      role: { id: superAdminRole.id },
    });
    await accountRepository.save(superAdminAccount);

    console.log(
      '✅ Super admin account created (username: "superadmin", password: "admin123").',
    );
  } else {
    console.log(
      'ℹ️  Super admin account already exists, skipping account creation.',
    );
  }

  // ── Create 5 families, 10 subfamilies each, 15 categories each ──
  const existingFamilies = await familyRepository.find();
  const familyByName = new Map(existingFamilies.map((f) => [f.name, f]));

  const targetFamilyNames = Array.from(
    { length: 5 },
    (_, fIdx) => `Family ${fIdx + 1}`,
  );
  const missingFamilies = targetFamilyNames
    .filter((name) => !familyByName.has(name))
    .map((name) => familyRepository.create({ name }));

  if (missingFamilies.length > 0) {
    const saved = await familyRepository.save(missingFamilies);
    saved.forEach((f) => familyByName.set(f.name, f));
  }

  const targetFamilies = targetFamilyNames.map(
    (name) => familyByName.get(name)!,
  );

  const existingSubfamilies = await subfamilyRepository.find();
  const subfamilyByKey = new Map(
    existingSubfamilies.map((sf) => [`${sf.family?.id}:${sf.name}`, sf]),
  );

  const missingSubfamilies: Subfamily[] = [];
  const targetSubfamilyMeta: Array<{
    key: string;
    fNum: number;
    sNum: number;
  }> = [];

  targetFamilies.forEach((family, fIdx) => {
    for (let sIdx = 0; sIdx < 10; sIdx++) {
      const name = `Subfamily ${fIdx + 1}.${sIdx + 1}`;
      const key = `${family.id}:${name}`;
      targetSubfamilyMeta.push({ key, fNum: fIdx + 1, sNum: sIdx + 1 });
      if (!subfamilyByKey.has(key)) {
        missingSubfamilies.push(
          subfamilyRepository.create({ name, family: { id: family.id } }),
        );
      }
    }
  });

  if (missingSubfamilies.length > 0) {
    const saved = await subfamilyRepository.save(missingSubfamilies);
    saved.forEach((sf) =>
      subfamilyByKey.set(`${sf.family?.id}:${sf.name}`, sf),
    );
  }

  const existingCategories = await categoryRepository.find();
  const existingCategoryKeys = new Set(
    existingCategories.map((c) => `${c.subfamily?.id}:${c.name}`),
  );

  const missingCategories: Category[] = [];
  for (const { key, fNum, sNum } of targetSubfamilyMeta) {
    const subfamily = subfamilyByKey.get(key)!;
    for (let cIdx = 0; cIdx < 15; cIdx++) {
      const name = `Category ${fNum}.${sNum}.${cIdx + 1}`;
      const catKey = `${subfamily.id}:${name}`;
      if (!existingCategoryKeys.has(catKey)) {
        missingCategories.push(
          categoryRepository.create({ name, subfamily: { id: subfamily.id } }),
        );
      }
    }
  }

  if (missingCategories.length > 0) {
    await categoryRepository.save(missingCategories, { chunk: 100 });
  }

  if (
    missingFamilies.length > 0 ||
    missingSubfamilies.length > 0 ||
    missingCategories.length > 0
  ) {
    console.log(
      `✅ Seeded ${missingFamilies.length} families, ${missingSubfamilies.length} subfamilies, and ${missingCategories.length} categories.`,
    );
  } else {
    console.log(
      'ℹ️  All 5 families, 50 subfamilies, and 750 categories already exist, skipping.',
    );
  }

  // ── Create 20 units (even if other rows exist) ──
  const existingUnitNames = new Set(
    (await unitRepository.find()).map((u) => u.name),
  );
  const missingUnits = Array.from({ length: 20 }, (_, idx) => `Unit ${idx + 1}`)
    .filter((name) => !existingUnitNames.has(name))
    .map((name) => unitRepository.create({ name }));

  if (missingUnits.length > 0) {
    await unitRepository.save(missingUnits);
    console.log(`✅ Seeded ${missingUnits.length} units.`);
  } else {
    console.log('ℹ️  All 20 seeded units already exist, skipping.');
  }

  // ── Create 20 warehouses / dépôts (even if other rows exist) ──
  const existingWarehouseNames = new Set(
    (await warehouseRepository.find()).map((w) => w.name),
  );
  const missingWarehouses = Array.from(
    { length: 20 },
    (_, idx) => `Dépôt ${idx + 1}`,
  )
    .filter((name) => !existingWarehouseNames.has(name))
    .map((name) => warehouseRepository.create({ name }));

  if (missingWarehouses.length > 0) {
    await warehouseRepository.save(missingWarehouses);
    console.log(`✅ Seeded ${missingWarehouses.length} warehouses.`);
  } else {
    console.log('ℹ️  All 20 seeded warehouses already exist, skipping.');
  }

  // ── Always create 20 suppliers, even if the table already has rows ──
  const supplierCountBefore = await supplierRepository.count();
  const newSuppliers = Array.from({ length: 20 }, (_, idx) => {
    const num = supplierCountBefore + idx + 1;
    return supplierRepository.create({
      name: `Fournisseur ${num}`,
      contact: `0550${String(num).padStart(6, '0')}`,
    });
  });
  await supplierRepository.save(newSuppliers);
  console.log(`✅ Seeded 20 suppliers (total: ${supplierCountBefore + 20}).`);

  // ── Always create 20 manufacturers, even if the table already has rows ──
  const manufacturerCountBefore = await manufacturerRepository.count();
  const newManufacturers = Array.from({ length: 20 }, (_, idx) => {
    const num = manufacturerCountBefore + idx + 1;
    return manufacturerRepository.create({
      name: `Fabricant ${num}`,
      contact: `0660${String(num).padStart(6, '0')}`,
      address: `Adresse Fabricant ${num}`,
    });
  });
  await manufacturerRepository.save(newManufacturers);
  console.log(
    `✅ Seeded 20 manufacturers (total: ${manufacturerCountBefore + 20}).`,
  );

  // ── Create 50 fake products (skipped if any product already exists) ──
  const existingProducts = await productRepository.count();

  if (existingProducts === 0) {
    // Fetch existing related entities to attach to the products (if any)
    const units = await unitRepository.find();
    const warehouses = await warehouseRepository.find();
    const categories = await categoryRepository.find();
    const suppliers = await supplierRepository.find();

    const productNames = [
      'Ciment Portland 42.5',
      'Sable de construction',
      'Gravier concassé',
      'Fer à béton 12mm',
      'Briques rouges',
      'Carrelage 60x60',
      'Peinture acrylique blanche',
      'Enduit de façade',
      'Tuyau PVC 110mm',
      'Câble électrique 2.5mm²',
      'Interrupteur simple',
      'Prise de courant double',
      'Plaque de plâtre BA13',
      'Laine de verre',
      'Parquet stratifié',
      'Porte intérieure en bois',
      'Fenêtre PVC double vitrage',
      'Robinet de lavabo',
      'WC suspendu',
      'Lavabo céramique',
      'Mortier colle',
      'Chape de ravoirage',
      'Fer à béton 8mm',
      'Fer à béton 16mm',
      'Treillis soudé 6mm',
      'Brique creuse 20x20',
      'Parpaing 20x20x40',
      'Joints de carrelage',
      'Imperméabilisant',
      'Colle à papier peint',
      'Cornière en aluminium',
      'Tube en cuivre 14mm',
      'Raccord PVC 90°',
      'Mastique 40Kg',
      'Colle néoprène',
      'Vernis à bois',
      'Diluant à peinture',
      'Bâche de protection',
      'Échafaudage en métal',
      'Brouette en métal',
      'Truelle',
      'Auge à mortier',
      'Niveau à bulle 1m',
      'Mètre ruban 5m',
      'Perceuse sans fil',
      'Disque à tronçonner',
      'Gants de protection',
      'Lunettes de sécurité',
      'Casque de chantier',
      'Veste haute visibilité',
    ];

    const productWarehouseRepository = app.get<Repository<ProductWarehouse>>(
      getRepositoryToken(ProductWarehouse),
    );

    for (let index = 0; index < productNames.length; index++) {
      const name = productNames[index];
      const initialStock = Math.round(Math.random() * 500);
      const product = productRepository.create({
        name,
        stock: initialStock,
        minimumStock: 10 + (index % 5) * 5,
        averagePrice: Math.round((5 + Math.random() * 200) * 100) / 100,
        unit: units.length ? { id: units[index % units.length].id } : undefined,
        category: categories.length
          ? { id: categories[index % categories.length].id }
          : undefined,
        suppliers: suppliers.length
          ? [{ id: suppliers[index % suppliers.length].id }]
          : undefined,
      });
      const savedProduct = await productRepository.save(product);

      if (warehouses.length) {
        await productWarehouseRepository.save(
          productWarehouseRepository.create({
            productId: savedProduct.id,
            warehouseId: warehouses[index % warehouses.length].id,
            stock: initialStock,
          }),
        );
      }
    }
    console.log(`✅ ${productNames.length} fake products created.`);

    await app.close();
  } else {
    console.log(
      `ℹ️  ${existingProducts} products already exist, skipping product seeding.`,
    );

    await app.close();
  }
}

bootstrap()
  .then(() => {
    console.log('🌱 Seeding complete!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Seeding failed:', error);
    process.exit(1);
  });
