import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Replaces the single `manager_id` column on `construction_sites` with a
 * many-to-many `construction_site_managers` join table. Existing managers are
 * backfilled as the first manager of their site.
 */
export class AddConstructionSiteManagers1800000017000
  implements MigrationInterface
{
  name = 'AddConstructionSiteManagers1800000017000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`construction_site_managers\` (\`constructionSiteId\` int NOT NULL, \`managerId\` int NOT NULL, INDEX \`IDX_construction_site_managers_site\` (\`constructionSiteId\`), INDEX \`IDX_construction_site_managers_manager\` (\`managerId\`), PRIMARY KEY (\`constructionSiteId\`, \`managerId\`)) ENGINE=InnoDB`,
    );

    // Backfill: keep the previous single manager as a manager of the site.
    await queryRunner.query(
      `INSERT INTO \`construction_site_managers\` (\`constructionSiteId\`, \`managerId\`)
       SELECT \`id\`, \`manager_id\`
       FROM \`construction_sites\`
       WHERE \`manager_id\` IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE \`construction_site_managers\` ADD CONSTRAINT \`FK_construction_site_managers_site\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`construction_site_managers\` ADD CONSTRAINT \`FK_construction_site_managers_manager\` FOREIGN KEY (\`managerId\`) REFERENCES \`accounts\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` DROP FOREIGN KEY \`FK_1b90fefacb351431cbc575ab618\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` DROP COLUMN \`manager_id\``,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` ADD \`manager_id\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`construction_sites\` ADD CONSTRAINT \`FK_1b90fefacb351431cbc575ab618\` FOREIGN KEY (\`manager_id\`) REFERENCES \`accounts\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `UPDATE \`construction_sites\` cs
       SET cs.\`manager_id\` = (
         SELECT csm.\`managerId\`
         FROM \`construction_site_managers\` csm
         WHERE csm.\`constructionSiteId\` = cs.\`id\`
         ORDER BY csm.\`managerId\` ASC
         LIMIT 1
       )`,
    );

    await queryRunner.query(
      `ALTER TABLE \`construction_site_managers\` DROP FOREIGN KEY \`FK_construction_site_managers_manager\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`construction_site_managers\` DROP FOREIGN KEY \`FK_construction_site_managers_site\``,
    );
    await queryRunner.query(`DROP TABLE \`construction_site_managers\``);
  }
}
