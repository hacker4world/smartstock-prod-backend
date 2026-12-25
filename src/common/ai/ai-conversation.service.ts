import {
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiClientService } from './ai-client.service';
import { buildConversationNameSystemPrompt } from './ai.naming-prompt';
import { AiConversationCacheService } from './ai-conversation-cache.service';
import { AiConversation } from './entities/ai-conversation.entity';
import {
  AiMessage,
  AiMessageRole,
  AiMessageType,
} from './entities/ai-message.entity';
import type {
  ConversationDetail,
  ConversationSummary,
  NewAiMessage,
  StoredAiMessage,
} from './conversation.types';

const DEFAULT_CONVERSATION_NAME = 'Nouvelle conversation';
const MAX_CONVERSATION_NAME_LENGTH = 80;
const MAX_FALLBACK_NAME_LENGTH = 60;

@Injectable()
export class AiConversationService {
  private readonly logger = new Logger(AiConversationService.name);
  private readonly conversationLocks = new Map<number, Promise<void>>();

  constructor(
    @InjectRepository(AiConversation)
    private readonly conversationRepository: Repository<AiConversation>,
    @InjectRepository(AiMessage)
    private readonly messageRepository: Repository<AiMessage>,
    private readonly aiClient: AiClientService,
    private readonly cache: AiConversationCacheService,
  ) {}

  async listConversations(userId: number): Promise<ConversationSummary[]> {
    const conversations = await this.conversationRepository.find({
      where: { userId },
      select: ['id', 'name'],
      order: { updatedAt: 'DESC', id: 'DESC' },
    });

    return conversations.map((conversation) => ({
      id: conversation.id,
      name: conversation.name,
    }));
  }

  async createConversation(
    userId: number,
    seedMessage?: string,
  ): Promise<ConversationSummary> {
    const name = await this.resolveConversationName(seedMessage);
    const conversation = this.conversationRepository.create({
      userId,
      name,
    });
    const saved = await this.conversationRepository.save(conversation);
    return { id: saved.id, name: saved.name };
  }

  async getConversation(
    userId: number,
    conversationId: number,
  ): Promise<ConversationDetail> {
    const conversation = await this.assertOwnedConversation(
      userId,
      conversationId,
    );

    const messages = await this.messageRepository.find({
      where: { conversationId },
      order: { sequence: 'ASC' },
    });

    return {
      id: conversation.id,
      name: conversation.name,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
      messages: messages.map((message) => ({
        id: message.id,
        sequence: message.sequence,
        turnId: message.turnId,
        role: message.role,
        type: message.type,
        content: message.content,
        toolCallId: message.toolCallId,
        toolName: message.toolName,
        toolArguments: message.toolArguments,
        createdAt: message.createdAt.toISOString(),
      })),
    };
  }

  async deleteConversation(
    userId: number,
    conversationId: number,
  ): Promise<void> {
    await this.assertOwnedConversation(userId, conversationId);

    await this.conversationRepository.manager.transaction(async (manager) => {
      await manager.delete(AiMessage, { conversationId });
      await manager.delete(AiConversation, { id: conversationId, userId });
    });

    await this.invalidateHistoryCache(conversationId);
  }

  async assertOwnedConversation(
    userId: number,
    conversationId: number,
  ): Promise<AiConversation> {
    const conversation = await this.conversationRepository.findOne({
      where: { id: conversationId, userId },
    });
    if (!conversation) {
      throw new NotFoundException('Conversation introuvable');
    }
    return conversation;
  }

  async loadHistory(conversationId: number): Promise<StoredAiMessage[]> {
    const cached = await this.cache.get(conversationId);
    if (cached) {
      return cached
        .slice()
        .sort((first, second) => first.sequence - second.sequence);
    }

    const rows = await this.messageRepository.find({
      where: { conversationId },
      order: { sequence: 'ASC' },
    });
    const stored = rows.map((row) => this.toStoredMessage(row));
    await this.cache.set(conversationId, stored);
    return stored;
  }

  async appendMessage(
    conversationId: number,
    input: NewAiMessage,
  ): Promise<StoredAiMessage> {
    const entity = this.messageRepository.create({
      conversationId,
      sequence: input.sequence,
      turnId: input.turnId ?? null,
      role: input.role,
      type: input.type,
      content: input.content ?? null,
      toolCallId: input.toolCallId ?? null,
      toolName: input.toolName ?? null,
      toolArguments: input.toolArguments ?? null,
      metadata: input.metadata ?? null,
    });
    const saved = await this.messageRepository.save(entity);
    return this.toStoredMessage(saved);
  }

  async cacheHistory(
    conversationId: number,
    history: StoredAiMessage[],
  ): Promise<void> {
    await this.cache.set(conversationId, history);
  }

  async invalidateHistoryCache(conversationId: number): Promise<void> {
    await this.cache.invalidate(conversationId);
  }

  async touchConversation(conversationId: number): Promise<void> {
    try {
      await this.conversationRepository.update(
        { id: conversationId },
        { updatedAt: new Date() },
      );
    } catch (error) {
      this.logger.warn(
        `Could not update conversation ${conversationId} timestamp: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Serializes chats on the same conversation in this process so message
   * sequence numbers and cached history stay strictly ordered.
   */
  async withConversationLock<T>(
    conversationId: number,
    task: () => Promise<T>,
  ): Promise<T> {
    const previous =
      this.conversationLocks.get(conversationId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous
      .catch(() => undefined)
      .then(() => gate);
    this.conversationLocks.set(conversationId, tail);

    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      release();
      if (this.conversationLocks.get(conversationId) === tail) {
        this.conversationLocks.delete(conversationId);
      }
    }
  }

  private toStoredMessage(entity: AiMessage): StoredAiMessage {
    return {
      id: entity.id,
      conversationId: entity.conversationId,
      sequence: entity.sequence,
      turnId: entity.turnId,
      role: entity.role,
      type: entity.type,
      content: entity.content,
      toolCallId: entity.toolCallId,
      toolName: entity.toolName,
      toolArguments: entity.toolArguments,
      metadata: entity.metadata,
      createdAt: entity.createdAt.toISOString(),
    };
  }

  private async resolveConversationName(seedMessage?: string): Promise<string> {
    const seed = seedMessage?.trim();
    if (!seed) return DEFAULT_CONVERSATION_NAME;

    try {
      const result = await this.aiClient.complete(
        [
          {
            role: 'system',
            content: buildConversationNameSystemPrompt(),
          },
          { role: 'user', content: seed },
        ],
        {
          maxOutputTokens: 48,
          temperature: 0.2,
        },
      );

      const name = this.sanitizeGeneratedName(result.content);
      if (name) return name;
    } catch (error) {
      this.logger.warn(
        `AI conversation naming failed; falling back to first message: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    return this.buildFallbackName(seed);
  }

  private sanitizeGeneratedName(raw: string | null): string {
    if (!raw) return '';

    const lines = raw
      .replace(/```[a-zA-Z0-9_-]*/g, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    let name = (lines[0] ?? '')
      .replace(/^["'`\u201c\u201d\u2018\u2019*_#\s]+/, '')
      .replace(/["'`\u201c\u201d\u2018\u2019*_#\s]+$/, '')
      .replace(
        /^(?:titre|title|conversation|nom)\s*[:\uFF1A\-\u2013\u2014]\s*/i,
        '',
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (!name) return '';

    if (name.length > MAX_CONVERSATION_NAME_LENGTH) {
      name = `${name
        .slice(0, MAX_CONVERSATION_NAME_LENGTH - 3)
        .trimEnd()}...`;
    }

    return name;
  }

  private buildFallbackName(seed: string): string {
    const cleaned = seed
      .replace(/[#*_`>~|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) return DEFAULT_CONVERSATION_NAME;
    if (cleaned.length <= MAX_FALLBACK_NAME_LENGTH) return cleaned;
    return `${cleaned.slice(0, MAX_FALLBACK_NAME_LENGTH - 3).trimEnd()}...`;
  }
}
