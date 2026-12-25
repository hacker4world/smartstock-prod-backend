import { Injectable } from '@nestjs/common';
import { Account } from '../../accounts-module/entities/account.entity';
import { AiClientService } from './ai-client.service';
import { AiChatLoggerService } from './ai-logger.service';
import { AiConversationService } from './ai-conversation.service';
import { buildSmartStockSystemPrompt } from './ai.system-prompt';
import type { AiMessage } from './ai.types';
import {
  buildProviderMessages,
  StoredAiMessage,
} from './conversation.types';
import {
  AiMessageRole,
  AiMessageType,
} from './entities/ai-message.entity';
import { SmartStockToolsService } from './tools/smartstock-tools.service';

export interface ChatResult {
  reply: string;
  conversationId: number;
}

const MAX_TOOL_ROUNDS = 6;
/** Initial call plus one follow-up call per allowed tool round. */
const MAX_MODEL_ROUNDS = MAX_TOOL_ROUNDS + 1;
const FALLBACK_TOOL_LIMIT_REPLY =
  'I could not finish gathering the data within the allowed number of steps. Please narrow the question and try again.';

function describeUser(user: Account): { userName?: string; userRole?: string } {
  const fullName = [user.firstname, user.lastname]
    .filter((part) => typeof part === 'string' && part.trim() !== '')
    .join(' ')
    .trim();
  return {
    userName: fullName || user.username || undefined,
    userRole: user.role?.name || undefined,
  };
}

/**
 * SmartStock AI assistant.
 *
 * Runs a bounded chat-completions tool loop: the model may call the
 * read-only SmartStock tools, receives their results as structured tool
 * messages, and then produces the final answer. Every turn is persisted in
 * order against the conversation so future requests can replay full history.
 */
@Injectable()
export class AiService {
  constructor(
    private readonly aiClient: AiClientService,
    private readonly tools: SmartStockToolsService,
    private readonly aiLog: AiChatLoggerService,
    private readonly conversations: AiConversationService,
  ) {}

  async chat(
    user: Account,
    conversationId: number,
    message: string,
  ): Promise<ChatResult> {
    await this.conversations.assertOwnedConversation(user.id, conversationId);

    return this.conversations.withConversationLock(conversationId, async () => {
      const log = await this.aiLog.startChat(message);

      try {
        // Re-check inside the lock in case the conversation was deleted while
        // this request waited for its turn.
        await this.conversations.assertOwnedConversation(
          user.id,
          conversationId,
        );

        const history = await this.conversations.loadHistory(conversationId);
        let nextSequence = history.reduce(
          (max, row) => Math.max(max, row.sequence),
          0,
        );
        let nextTurnId = history.reduce(
          (max, row) => Math.max(max, row.turnId ?? 0),
          0,
        );
        const orderedHistory: StoredAiMessage[] = [...history];

        const append = async (
          row: Omit<
            Parameters<AiConversationService['appendMessage']>[1],
            'sequence'
          >,
        ): Promise<StoredAiMessage> => {
          nextSequence += 1;
          const saved = await this.conversations.appendMessage(
            conversationId,
            { ...row, sequence: nextSequence },
          );
          orderedHistory.push(saved);
          return saved;
        };

        const nextTurn = (): number => {
          nextTurnId += 1;
          return nextTurnId;
        };

        await append({
          role: AiMessageRole.USER,
          type: AiMessageType.USER_MESSAGE,
          content: message,
        });

        const { userName, userRole } = describeUser(user);
        const messages: AiMessage[] = [
          {
            role: 'system',
            content: buildSmartStockSystemPrompt({ userName, userRole }),
          },
          ...buildProviderMessages(orderedHistory),
        ];

        const toolDefinitions = this.tools.getDefinitions();
        const toolContext = { userId: user.id };
        let reply = '';

        for (let round = 1; round <= MAX_MODEL_ROUNDS; round += 1) {
          log.logRoundStart(
            round,
            MAX_MODEL_ROUNDS,
            this.aiClient.model,
            messages.length,
          );

          const result = await this.aiClient.complete(messages, {
            tools: toolDefinitions,
          });

          log.logReasoning(round, result.reasoning);
          log.logTextResponse(
            round,
            result.content,
            result.finishReason,
            result.usage,
          );
          log.logToolCalls(round, result.toolCalls);

          const turnId = nextTurn();
          const content = result.content?.trim() ?? '';

          if (result.reasoning?.trim()) {
            await append({
              turnId,
              role: AiMessageRole.ASSISTANT,
              type: AiMessageType.REASONING,
              content: result.reasoning.trim(),
            });
          }

          if (result.toolCalls.length === 0) {
            reply = content || FALLBACK_TOOL_LIMIT_REPLY;
            await append({
              turnId,
              role: AiMessageRole.ASSISTANT,
              type: AiMessageType.FINAL_MESSAGE,
              content: reply,
            });
            log.logFinalAnswer(round, reply);
            break;
          }

          if (round === MAX_MODEL_ROUNDS) {
            reply = content || FALLBACK_TOOL_LIMIT_REPLY;
            await append({
              turnId,
              role: AiMessageRole.ASSISTANT,
              type: AiMessageType.FINAL_MESSAGE,
              content: reply,
            });
            log.logFinalAnswer(
              round,
              reply,
              'reached maximum tool rounds; tool calls were not executed',
            );
            break;
          }

          if (content) {
            await append({
              turnId,
              role: AiMessageRole.ASSISTANT,
              type: AiMessageType.ASSISTANT_MESSAGE,
              content,
            });
          }

          for (const toolCall of result.toolCalls) {
            await append({
              turnId,
              role: AiMessageRole.ASSISTANT,
              type: AiMessageType.TOOL_CALL,
              toolCallId: toolCall.id,
              toolName: toolCall.function.name,
              toolArguments: toolCall.function.arguments,
              metadata: { toolCallType: toolCall.type },
            });
          }

          messages.push(result.assistantMessage);

          for (const toolCall of result.toolCalls) {
            const output = await this.tools.execute(
              toolCall.function.name,
              toolCall.function.arguments,
              toolContext,
            );
            log.logToolResult(round, toolCall, output);
            const serialized = JSON.stringify(output);
            await append({
              turnId,
              role: AiMessageRole.TOOL,
              type: AiMessageType.TOOL_RESULT,
              content: serialized,
              toolCallId: toolCall.id,
              toolName: toolCall.function.name,
            });
            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: serialized,
            });
          }
        }

        if (!reply) {
          reply = FALLBACK_TOOL_LIMIT_REPLY;
          await append({
            turnId: nextTurn(),
            role: AiMessageRole.ASSISTANT,
            type: AiMessageType.FINAL_MESSAGE,
            content: reply,
          });
        }

        await this.conversations.cacheHistory(conversationId, orderedHistory);
        await this.conversations.touchConversation(conversationId);
        return { reply, conversationId };
      } catch (error) {
        log.logError(error);
        await this.conversations.invalidateHistoryCache(conversationId);
        throw error;
      } finally {
        await log.close();
      }
    });
  }
}
