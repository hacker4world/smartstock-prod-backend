import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFromWarehouseToExports1800000014000
  implements MigrationInterface
{
  name = 'AddFromWarehouseToExports1800000014000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD \`fromWarehouseId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_exports_fromWarehouse\` FOREIGN KEY (\`fromWarehouseId\`) REFERENCES \`warehouses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_exports_fromWarehouse\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP COLUMN \`fromWarehouseId\``,
    );
  }
}
