import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWarehouseToImportItems1800000012000
  implements MigrationInterface
{
  name = 'AddWarehouseToImportItems1800000012000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`import_items\` ADD \`warehouseId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_items\` ADD CONSTRAINT \`FK_import_items_warehouse\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // Backfill existing items with the product's largest warehouse association
    // (ties broken by lowest warehouse id) so legacy imports still target a
    // concrete warehouse.
    await queryRunner.query(
      `UPDATE \`import_items\` ii
       SET ii.\`warehouseId\` = (
         SELECT pw.\`warehouseId\` FROM \`product_warehouses\` pw
         WHERE pw.\`productId\` = ii.\`productId\`
         ORDER BY pw.\`stock\` DESC, pw.\`warehouseId\` ASC
         LIMIT 1
       )
       WHERE ii.\`warehouseId\` IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`import_items\` DROP FOREIGN KEY \`FK_import_items_warehouse\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_items\` DROP COLUMN \`warehouseId\``,
    );
  }
}
