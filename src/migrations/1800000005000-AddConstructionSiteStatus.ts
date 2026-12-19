import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds an overall status to construction sites:
 * `not_started` (default for new sites), `in_progress` or `completed`.
 * Existing sites are backfilled with `not_started` by the column default.
 */
export class AddConstructionSiteStatus1800000005000
  implements MigrationInterface
{
  name = 'AddConstructionSiteStatus1800000005000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` ADD \`status\` enum('not_started', 'in_progress', 'completed') NOT NULL DEFAULT 'not_started'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` DROP COLUMN \`status\``,
    );
  }
}
