import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Deleting a construction site now keeps exports, returns and product requests
 * attached to no site (SET NULL) instead of deleting them. The site name is
 * snapshotted on each document so the UI can still show what it was linked to.
 *
 * Deleting a family now detaches its subfamilies (SET NULL), and deleting a
 * subfamily detaches its categories (SET NULL) instead of cascading deletes.
 */
export class DetachConstructionSiteAndClassification1800000004000
  implements MigrationInterface
{
  name = 'DetachConstructionSiteAndClassification1800000004000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // --- Construction site name snapshots ---
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD \`constructionSiteName\` varchar(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`returns\` ADD \`constructionSiteName\` varchar(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_request\` ADD \`constructionSiteName\` varchar(255) NULL`,
    );

    await queryRunner.query(
      `UPDATE \`exports\` e
       INNER JOIN \`construction_sites\` cs ON cs.\`id\` = e.\`constructionSiteId\`
       SET e.\`constructionSiteName\` = cs.\`name\`
       WHERE e.\`constructionSiteId\` IS NOT NULL AND e.\`constructionSiteName\` IS NULL`,
    );
    await queryRunner.query(
      `UPDATE \`returns\` r
       INNER JOIN \`construction_sites\` cs ON cs.\`id\` = r.\`constructionSiteId\`
       SET r.\`constructionSiteName\` = cs.\`name\`
       WHERE r.\`constructionSiteId\` IS NOT NULL AND r.\`constructionSiteName\` IS NULL`,
    );
    await queryRunner.query(
      `UPDATE \`product_request\` pr
       INNER JOIN \`construction_sites\` cs ON cs.\`id\` = pr.\`constructionSiteId\`
       SET pr.\`constructionSiteName\` = cs.\`name\`
       WHERE pr.\`constructionSiteId\` IS NOT NULL AND pr.\`constructionSiteName\` IS NULL`,
    );

    // --- Construction site FKs: SET NULL instead of CASCADE ---
    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_d9aefb62740dba44c6f91c59b0d\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_d9aefb62740dba44c6f91c59b0d\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`returns\` DROP FOREIGN KEY \`FK_5887a45e3c2e907970fa7bc44c2\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`returns\` ADD CONSTRAINT \`FK_5887a45e3c2e907970fa7bc44c2\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`product_request\` DROP FOREIGN KEY \`FK_f8a3f74a90987b79f97a184a511\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_request\` ADD CONSTRAINT \`FK_f8a3f74a90987b79f97a184a511\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // --- Classification FKs: SET NULL instead of CASCADE ---
    await queryRunner.query(
      `ALTER TABLE \`subfamilies\` DROP FOREIGN KEY \`FK_e3d271c186d3e498a2cf3666745\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`subfamilies\` MODIFY \`familyId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`subfamilies\` ADD CONSTRAINT \`FK_e3d271c186d3e498a2cf3666745\` FOREIGN KEY (\`familyId\`) REFERENCES \`families\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`categories\` DROP FOREIGN KEY \`FK_caf02aa7da74b42da7885fc483f\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`categories\` MODIFY \`subfamilyId\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`categories\` ADD CONSTRAINT \`FK_caf02aa7da74b42da7885fc483f\` FOREIGN KEY (\`subfamilyId\`) REFERENCES \`subfamilies\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert categories to CASCADE + NOT NULL (orphan categories cannot exist
    // under the old schema).
    await queryRunner.query(
      `ALTER TABLE \`categories\` DROP FOREIGN KEY \`FK_caf02aa7da74b42da7885fc483f\``,
    );
    await queryRunner.query(
      `DELETE FROM \`categories\` WHERE \`subfamilyId\` IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`categories\` MODIFY \`subfamilyId\` int NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`categories\` ADD CONSTRAINT \`FK_caf02aa7da74b42da7885fc483f\` FOREIGN KEY (\`subfamilyId\`) REFERENCES \`subfamilies\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Revert subfamilies to CASCADE + NOT NULL (deletes orphan subfamilies,
    // which also removes their categories through the CASCADE above).
    await queryRunner.query(
      `ALTER TABLE \`subfamilies\` DROP FOREIGN KEY \`FK_e3d271c186d3e498a2cf3666745\``,
    );
    await queryRunner.query(
      `DELETE FROM \`subfamilies\` WHERE \`familyId\` IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`subfamilies\` MODIFY \`familyId\` int NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`subfamilies\` ADD CONSTRAINT \`FK_e3d271c186d3e498a2cf3666745\` FOREIGN KEY (\`familyId\`) REFERENCES \`families\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Revert construction site FKs to CASCADE.
    await queryRunner.query(
      `ALTER TABLE \`product_request\` DROP FOREIGN KEY \`FK_f8a3f74a90987b79f97a184a511\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`product_request\` ADD CONSTRAINT \`FK_f8a3f74a90987b79f97a184a511\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`returns\` DROP FOREIGN KEY \`FK_5887a45e3c2e907970fa7bc44c2\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`returns\` ADD CONSTRAINT \`FK_5887a45e3c2e907970fa7bc44c2\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP FOREIGN KEY \`FK_d9aefb62740dba44c6f91c59b0d\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` ADD CONSTRAINT \`FK_d9aefb62740dba44c6f91c59b0d\` FOREIGN KEY (\`constructionSiteId\`) REFERENCES \`construction_sites\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Drop snapshot columns.
    await queryRunner.query(
      `ALTER TABLE \`product_request\` DROP COLUMN \`constructionSiteName\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`returns\` DROP COLUMN \`constructionSiteName\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`exports\` DROP COLUMN \`constructionSiteName\``,
    );
  }
}
