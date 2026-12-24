import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

/**
 * Singleton settings row for the SmartStock AI agent.
 * The row with id = 1 stores whether the agent is enabled.
 */
@Entity('ai_agent_settings')
export class AiAgentSettings {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;
}
