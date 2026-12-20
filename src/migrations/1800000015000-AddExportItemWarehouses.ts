import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExportItemWarehouses1800000015000
  implements MigrationInterface
{
  name = 'AddExportItemWarehouses1800000015000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`export_item_warehouses\` (\`id\` int NOT NULL AUTO_INCREMENT, \`exitedStock\` decimal(12,2) NOT NULL DEFAULT '0.00', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`exportItemId\` int NOT NULL, \`warehouseId\` int NULL, INDEX \`IDX_export_item_warehouses_item\` (\`exportItemId\`), INDEX \`IDX_export_item_warehouses_warehouse\` (\`warehouseId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`export_item_warehouses\` ADD CONSTRAINT \`FK_export_item_warehouses_item\` FOREIGN KEY (\`exportItemId\`) REFERENCES \`export_items\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`export_item_warehouses\` ADD CONSTRAINT \`FK_export_item_warehouses_warehouse\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`export_item_warehouses\` DROP FOREIGN KEY \`FK_export_item_warehouses_warehouse\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`export_item_warehouses\` DROP FOREIGN KEY \`FK_export_item_warehouses_item\``,
    );
    await queryRunner.query(`DROP TABLE \`export_item_warehouses\``);
  }
}
