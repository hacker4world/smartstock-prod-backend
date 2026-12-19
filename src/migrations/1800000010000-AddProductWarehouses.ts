import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProductWarehouses1800000010000 implements MigrationInterface {
  name = 'AddProductWarehouses1800000010000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`product_warehouses\` (\`productId\` int NOT NULL, \`warehouseId\` int NOT NULL, \`stock\` decimal(12,2) NOT NULL DEFAULT '0.00', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_product_warehouses_product\` (\`productId\`), INDEX \`IDX_product_warehouses_warehouse\` (\`warehouseId\`), PRIMARY KEY (\`productId\`, \`warehouseId\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_warehouses\` ADD CONSTRAINT \`FK_product_warehouses_product\` FOREIGN KEY (\`productId\`) REFERENCES \`products\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_warehouses\` ADD CONSTRAINT \`FK_product_warehouses_warehouse\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Backfill: the stock that was stored on the product belonged entirely to
    // its previous single warehouse association.
    await queryRunner.query(
      `INSERT INTO \`product_warehouses\` (\`productId\`, \`warehouseId\`, \`stock\`, \`createdAt\`, \`updatedAt\`)
       SELECT \`id\`, \`warehouseId\`, \`stock\`, \`createdAt\`, \`updatedAt\`
       FROM \`products\`
       WHERE \`warehouseId\` IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE \`products\` DROP FOREIGN KEY \`FK_2e593d5836b65fc8f8056b364fe\``,
    );
    await queryRunner.query(`ALTER TABLE \`products\` DROP COLUMN \`warehouseId\``);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`products\` ADD \`warehouseId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`products\` ADD CONSTRAINT \`FK_2e593d5836b65fc8f8056b364fe\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `UPDATE \`products\` p
       SET p.\`warehouseId\` = (
         SELECT pw.\`warehouseId\` FROM \`product_warehouses\` pw
         WHERE pw.\`productId\` = p.\`id\`
         ORDER BY pw.\`stock\` DESC, pw.\`warehouseId\` ASC
         LIMIT 1
       )`,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_warehouses\` DROP FOREIGN KEY \`FK_product_warehouses_warehouse\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_warehouses\` DROP FOREIGN KEY \`FK_product_warehouses_product\``,
    );
    await queryRunner.query(`DROP TABLE \`product_warehouses\``);
  }
}
