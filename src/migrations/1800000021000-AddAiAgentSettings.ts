import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiAgentSettings1800000021000 implements MigrationInterface {
  name = 'AddAiAgentSettings1800000021000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`ai_agent_settings\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`enabled\` tinyint NOT NULL DEFAULT 1,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `INSERT INTO \`ai_agent_settings\` (\`id\`, \`enabled\`)
       SELECT 1, 1
       WHERE NOT EXISTS (
         SELECT 1 FROM \`ai_agent_settings\` WHERE \`id\` = 1
       )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`ai_agent_settings\``);
  }
}
