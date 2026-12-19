import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTvaToProducts1800000011000 implements MigrationInterface {
  name = 'AddTvaToProducts1800000011000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`products\` ADD \`tvaId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`products\` ADD INDEX \`IDX_products_tva\` (\`tvaId\`)`,
    );
    await queryRunner.query(
      `ALTER TABLE \`products\` ADD CONSTRAINT \`FK_products_tva\` FOREIGN KEY (\`tvaId\`) REFERENCES \`tva\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`products\` DROP FOREIGN KEY \`FK_products_tva\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`products\` DROP INDEX \`IDX_products_tva\``,
    );
    await queryRunner.query(`ALTER TABLE \`products\` DROP COLUMN \`tvaId\``);
  }
}
