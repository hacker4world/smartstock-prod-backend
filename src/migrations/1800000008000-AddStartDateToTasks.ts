import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStartDateToTasks1800000008000 implements MigrationInterface {
  name = 'AddStartDateToTasks1800000008000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`tasks\` ADD \`startDate\` date NULL`,
    );
    await queryRunner.query(
      `UPDATE \`tasks\` SET \`startDate\` = DATE(\`createdAt\`) WHERE \`startDate\` IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`tasks\` MODIFY COLUMN \`startDate\` date NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`tasks\` DROP COLUMN \`startDate\``,
    );
  }
}
