import { MigrationInterface, QueryRunner } from 'typeorm';

export class RefactorImportItemWarehouses1800000013000
  implements MigrationInterface
{
  name = 'RefactorImportItemWarehouses1800000013000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`import_item_warehouses\` (\`id\` int NOT NULL AUTO_INCREMENT, \`enteredStock\` decimal(12,2) NOT NULL DEFAULT '0.00', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`importItemId\` int NOT NULL, \`warehouseId\` int NULL, INDEX \`IDX_import_item_warehouses_item\` (\`importItemId\`), INDEX \`IDX_import_item_warehouses_warehouse\` (\`warehouseId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_item_warehouses\` ADD CONSTRAINT \`FK_import_item_warehouses_item\` FOREIGN KEY (\`importItemId\`) REFERENCES \`import_items\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_item_warehouses\` ADD CONSTRAINT \`FK_import_item_warehouses_warehouse\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // Move the single warehouse/quantity stored on legacy import items into
    // the new per-warehouse child table.
    await queryRunner.query(
      `INSERT INTO \`import_item_warehouses\` (\`importItemId\`, \`warehouseId\`, \`enteredStock\`, \`createdAt\`, \`updatedAt\`)
       SELECT \`id\`, \`warehouseId\`, \`enteredStock\`, \`createdAt\`, \`updatedAt\`
       FROM \`import_items\``,
    );

    await queryRunner.query(
      `ALTER TABLE \`import_items\` DROP FOREIGN KEY \`FK_import_items_warehouse\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_items\` DROP COLUMN \`warehouseId\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_items\` DROP COLUMN \`enteredStock\``,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`import_items\` ADD \`warehouseId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_items\` ADD \`enteredStock\` decimal(12,2) NOT NULL DEFAULT '0.00'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_items\` ADD CONSTRAINT \`FK_import_items_warehouse\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `UPDATE \`import_items\` ii
       SET ii.\`enteredStock\` = COALESCE((
             SELECT SUM(iw.\`enteredStock\`) FROM \`import_item_warehouses\` iw
             WHERE iw.\`importItemId\` = ii.\`id\`
           ), 0),
           ii.\`warehouseId\` = (
             SELECT iw.\`warehouseId\` FROM \`import_item_warehouses\` iw
             WHERE iw.\`importItemId\` = ii.\`id\`
             ORDER BY iw.\`enteredStock\` DESC, iw.\`id\` ASC
             LIMIT 1
           )`,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_item_warehouses\` DROP FOREIGN KEY \`FK_import_item_warehouses_warehouse\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`import_item_warehouses\` DROP FOREIGN KEY \`FK_import_item_warehouses_item\``,
    );
    await queryRunner.query(`DROP TABLE \`import_item_warehouses\``);
  }
}
