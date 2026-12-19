import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `location_type` (`manual` | `map`), `lat`, and `long` columns to
 * `suppliers`, `manufacturers`, `construction_sites`, and `warehouses`,
 * and adds the `address` column to `suppliers`.
 */
export class AddLocationFieldsToEntities1800000006000
  implements MigrationInterface
{
  name = 'AddLocationFieldsToEntities1800000006000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`suppliers\` ADD \`address\` text NULL, ADD \`location_type\` enum('manual', 'map') NOT NULL DEFAULT 'manual', ADD \`lat\` double NULL, ADD \`long\` double NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`manufacturers\` ADD \`location_type\` enum('manual', 'map') NOT NULL DEFAULT 'manual', ADD \`lat\` double NULL, ADD \`long\` double NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` ADD \`location_type\` enum('manual', 'map') NOT NULL DEFAULT 'manual', ADD \`lat\` double NULL, ADD \`long\` double NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`warehouses\` ADD \`location_type\` enum('manual', 'map') NOT NULL DEFAULT 'manual', ADD \`lat\` double NULL, ADD \`long\` double NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`warehouses\` DROP COLUMN \`long\`, DROP COLUMN \`lat\`, DROP COLUMN \`location_type\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` DROP COLUMN \`long\`, DROP COLUMN \`lat\`, DROP COLUMN \`location_type\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`manufacturers\` DROP COLUMN \`long\`, DROP COLUMN \`lat\`, DROP COLUMN \`location_type\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`suppliers\` DROP COLUMN \`long\`, DROP COLUMN \`lat\`, DROP COLUMN \`location_type\`, DROP COLUMN \`address\``,
    );
  }
}
