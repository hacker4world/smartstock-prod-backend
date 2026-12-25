import type { AiAssistantMessage, AiMessage, AiToolCall } from './ai.types';
import { AiMessageRole, AiMessageType } from './entities/ai-message.entity';

/** Serializable representation of a persisted AI message (also cached in Redis). */
export interface StoredAiMessage {
  id: number;
  conversationId: number;
  sequence: number;
  turnId: number | null;
  role: AiMessageRole;
  type: AiMessageType;
  content: string | null;
  toolCallId: string | null;
  toolName: string | null;
  toolArguments: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface NewAiMessage {
  sequence: number;
  turnId?: number | null;
  role: AiMessageRole;
  type: AiMessageType;
  content?: string | null;
  toolCallId?: string | null;
  toolName?: string | null;
  toolArguments?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ConversationSummary {
  id: number;
  name: string;
}

export interface ConversationMessageDto {
  id: number;
  sequence: number;
  turnId: number | null;
  role: AiMessageRole;
  type: AiMessageType;
  content: string | null;
  toolCallId: string | null;
  toolName: string | null;
  toolArguments: string | null;
  createdAt: string;
}

export interface ConversationDetail {
  id: number;
  name: string;
  createdAt: string;
  updatedAt: string;
  messages: ConversationMessageDto[];
}

/**
 * Rebuilds the OpenAI-compatible message history sent back to the model from
 * the ordered persisted turns.
 *
 * Rules:
 * - user messages are replayed as-is
 * - reasoning rows are stored for audit/UI but not sent back to the provider
 * - assistant text + tool calls from the same assistant turn are merged into
 *   one assistant message, followed by their tool result messages
 * - final assistant messages are replayed as regular assistant messages
 */
export function buildProviderMessages(
  history: StoredAiMessage[],
): AiMessage[] {
  const providerMessages: AiMessage[] = [];
  let pendingTurnId: number | null = null;
  let pendingContent: string[] = [];
  let pendingToolCalls: AiToolCall[] = [];

  const flushPendingAssistant = (): void => {
    if (pendingToolCalls.length > 0) {
      const assistantMessage = {
        role: 'assistant',
        content: pendingContent.length > 0 ? pendingContent.join('\n') : null,
        tool_calls: pendingToolCalls,
      } as AiAssistantMessage;
      providerMessages.push(assistantMessage);
    } else if (pendingContent.length > 0) {
      providerMessages.push({
        role: 'assistant',
        content: pendingContent.join('\n'),
      });
    }

    pendingTurnId = null;
    pendingContent = [];
    pendingToolCalls = [];
  };

  const switchTurnIfNeeded = (turnId: number | null): void => {
    if (
      pendingTurnId !== null &&
      turnId !== null &&
      pendingTurnId !== turnId
    ) {
      flushPendingAssistant();
    }
    if (pendingTurnId === null && turnId !== null) {
      pendingTurnId = turnId;
    }
  };

  for (const row of history) {
    switch (row.type) {
      case AiMessageType.REASONING:
        // Provider reasoning is persisted for the transcript but not replayed.
        break;

      case AiMessageType.USER_MESSAGE:
        flushPendingAssistant();
        providerMessages.push({
          role: 'user',
          content: row.content ?? '',
        });
        break;

      case AiMessageType.ASSISTANT_MESSAGE:
        switchTurnIfNeeded(row.turnId);
        if (row.content && row.content.trim() !== '') {
          pendingContent.push(row.content);
        }
        break;

      case AiMessageType.TOOL_CALL:
        switchTurnIfNeeded(row.turnId);
        if (row.toolCallId && row.toolName) {
          pendingToolCalls.push({
            id: row.toolCallId,
            type: 'function',
            function: {
              name: row.toolName,
              arguments: row.toolArguments ?? '{}',
            },
          });
        }
        break;

      case AiMessageType.TOOL_RESULT:
        flushPendingAssistant();
        providerMessages.push({
          role: 'tool',
          tool_call_id: row.toolCallId ?? '',
          content: row.content ?? '',
        } as AiMessage);
        break;

      case AiMessageType.FINAL_MESSAGE:
        flushPendingAssistant();
        providerMessages.push({
          role: 'assistant',
          content: row.content ?? '',
        });
        break;
    }
  }

  flushPendingAssistant();

  return providerMessages;
}
