import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Makes deleting referenced entities safe instead of failing with a foreign
 * key error:
 *  - deleting a supplier / manufacturer detaches it from products
 *    (join-table rows are cascaded away)
 *  - deleting a warehouse keeps exports but detaches them (SET NULL)
 *  - deleting an account keeps its documents but detaches them (SET NULL)
 *  - deleting a role keeps its accounts but detaches them (SET NULL)
 */
export class DetachRelationsOnDelete1800000003000
  implements MigrationInterface
{
  name = 'DetachRelationsOnDelete1800000003000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Supplier / manufacturer → products join tables: cascade delete rows.
    await queryRunner.query(
      `ALTER TABLE \`product_suppliers\` DROP FOREIGN KEY \`FK_24565cd85eadd13f60e28975222\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_suppliers\` ADD CONSTRAINT \`FK_24565cd85eadd13f60e28975222\` FOREIGN KEY (\`supplierId\`) REFERENCES \`suppliers\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`product_manufacturers\` DROP FOREIGN KEY \`FK_d19c517e3b9caa5c971ebbe54a7\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_manufacturers\` ADD CONSTRAINT \`FK_d19c517e3b9caa5c971ebbe54a7\` FOREIGN KEY (\`manufacturerId\`) REFERENCES \`manufacturers\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Warehouse → exports: keep the export, detach the warehouse.
    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_7885cdbf2c934f8c5316586781e\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_7885cdbf2c934f8c5316586781e\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // Account → documents: keep the documents, detach the account.
    await queryRunner.query(
      `ALTER TABLE \`imports\` DROP FOREIGN KEY \`FK_1381bc9a9c06a256e6e52092bd6\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`imports\` ADD CONSTRAINT \`FK_1381bc9a9c06a256e6e52092bd6\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_329276561d693d3c676cf308645\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_329276561d693d3c676cf308645\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`returns\` DROP FOREIGN KEY \`FK_72c186e68e84706dd637e7c17c4\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`returns\` ADD CONSTRAINT \`FK_72c186e68e84706dd637e7c17c4\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`product_request\` DROP FOREIGN KEY \`FK_86aea89c38584621ca0aa377593\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_request\` ADD CONSTRAINT \`FK_86aea89c38584621ca0aa377593\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // Role → accounts: keep the account, remove its role.
    await queryRunner.query(
      `ALTER TABLE \`accounts\` DROP FOREIGN KEY \`FK_fb8505547017736dcb551014c17\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`accounts\` ADD CONSTRAINT \`FK_fb8505547017736dcb551014c17\` FOREIGN KEY (\`roleId\`) REFERENCES \`roles\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`accounts\` DROP FOREIGN KEY \`FK_fb8505547017736dcb551014c17\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`accounts\` ADD CONSTRAINT \`FK_fb8505547017736dcb551014c17\` FOREIGN KEY (\`roleId\`) REFERENCES \`roles\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`product_request\` DROP FOREIGN KEY \`FK_86aea89c38584621ca0aa377593\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_request\` ADD CONSTRAINT \`FK_86aea89c38584621ca0aa377593\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`returns\` DROP FOREIGN KEY \`FK_72c186e68e84706dd637e7c17c4\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`returns\` ADD CONSTRAINT \`FK_72c186e68e84706dd637e7c17c4\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_329276561d693d3c676cf308645\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_329276561d693d3c676cf308645\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`imports\` DROP FOREIGN KEY \`FK_1381bc9a9c06a256e6e52092bd6\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`imports\` ADD CONSTRAINT \`FK_1381bc9a9c06a256e6e52092bd6\` FOREIGN KEY (\`accountId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_7885cdbf2c934f8c5316586781e\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_7885cdbf2c934f8c5316586781e\` FOREIGN KEY (\`warehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`product_manufacturers\` DROP FOREIGN KEY \`FK_d19c517e3b9caa5c971ebbe54a7\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_manufacturers\` ADD CONSTRAINT \`FK_d19c517e3b9caa5c971ebbe54a7\` FOREIGN KEY (\`manufacturerId\`) REFERENCES \`manufacturers\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`product_suppliers\` DROP FOREIGN KEY \`FK_24565cd85eadd13f60e28975222\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_suppliers\` ADD CONSTRAINT \`FK_24565cd85eadd13f60e28975222\` FOREIGN KEY (\`supplierId\`) REFERENCES \`suppliers\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }
}
