import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AiConversation } from './ai-conversation.entity';

export enum AiMessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  TOOL = 'tool',
}

/**
 * Semantic kind of a stored turn. Every step of the agent loop is stored as
 * its own row so the transcript can be inspected and replayed in order.
 */
export enum AiMessageType {
  /** A message sent by the user. */
  USER_MESSAGE = 'user_message',
  /** Optional assistant text returned alongside tool calls (intermediate). */
  ASSISTANT_MESSAGE = 'assistant_message',
  /** Provider reasoning / chain-of-thought for an assistant turn. */
  REASONING = 'reasoning',
  /** A single tool invocation requested by the model. */
  TOOL_CALL = 'tool_call',
  /** The structured result returned by a tool invocation. */
  TOOL_RESULT = 'tool_result',
  /** The final assistant reply shown to the user. */
  FINAL_MESSAGE = 'final_message',
}

@Entity('ai_messages')
@Index(['conversationId', 'sequence'], { unique: true })
export class AiMessage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  conversationId: number;

  @ManyToOne(() => AiConversation, (conversation) => conversation.messages, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'conversationId' })
  conversation: AiConversation;

  /** Strictly increasing per-conversation order used to replay history. */
  @Column({ type: 'int' })
  sequence: number;

  /**
   * Groups all rows produced by one assistant completion (reasoning, tool
   * calls, tool results and final/intermediate text).
   */
  @Column({ type: 'int', nullable: true })
  turnId: number | null;

  @Column({ type: 'enum', enum: AiMessageRole })
  role: AiMessageRole;

  @Column({ type: 'enum', enum: AiMessageType })
  type: AiMessageType;

  @Column({ type: 'longtext', nullable: true })
  content: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  toolCallId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  toolName: string | null;

  @Column({ type: 'longtext', nullable: true })
  toolArguments: string | null;

  @Column({ type: 'json', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;
}
