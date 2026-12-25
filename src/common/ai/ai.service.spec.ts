import { AiService } from './ai.service';
import {
  AiMessageRole,
  AiMessageType,
} from './entities/ai-message.entity';
import type { StoredAiMessage } from './conversation.types';
import type { Account } from '../../accounts-module/entities/account.entity';

const user = {
  id: 42,
  firstname: 'Ada',
  lastname: 'Lovelace',
  username: 'ada',
  role: { name: 'Manager' },
} as Account;

function storedRow(
  sequence: number,
  overrides: Partial<StoredAiMessage>,
): StoredAiMessage {
  return {
    id: sequence,
    conversationId: 5,
    sequence,
    turnId: null,
    role: AiMessageRole.ASSISTANT,
    type: AiMessageType.FINAL_MESSAGE,
    content: null,
    toolCallId: null,
    toolName: null,
    toolArguments: null,
    metadata: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function createHarness(options: {
  history?: StoredAiMessage[];
  completions: Array<Record<string, unknown>>;
}) {
  const history = options.history ?? [];
  let sequence = history.reduce((max, row) => Math.max(max, row.sequence), 0);
  let id = history.reduce((max, row) => Math.max(max, row.id), 0);

  const conversations = {
    assertOwnedConversation: jest.fn().mockResolvedValue({ id: 5 }),
    withConversationLock: jest.fn(
      async (_id: number, task: () => Promise<unknown>) => task(),
    ),
    loadHistory: jest.fn().mockResolvedValue(history),
    appendMessage: jest.fn(async (conversationId: number, input: any) => {
      sequence += 1;
      id += 1;
      return {
        id,
        conversationId,
        sequence,
        turnId: input.turnId ?? null,
        role: input.role,
        type: input.type,
        content: input.content ?? null,
        toolCallId: input.toolCallId ?? null,
        toolName: input.toolName ?? null,
        toolArguments: input.toolArguments ?? null,
        metadata: input.metadata ?? null,
        createdAt: '2026-01-02T00:00:00.000Z',
      } satisfies StoredAiMessage;
    }),
    cacheHistory: jest.fn().mockResolvedValue(undefined),
    invalidateHistoryCache: jest.fn().mockResolvedValue(undefined),
    touchConversation: jest.fn().mockResolvedValue(undefined),
  };

  const queue = [...options.completions];
  const completeContexts: unknown[][] = [];
  const aiClient = {
    model: 'test-model',
    complete: jest.fn(async (messages: unknown[]) => {
      completeContexts.push(JSON.parse(JSON.stringify(messages)));
      const next = queue.shift();
      if (!next) throw new Error('Unexpected extra completion call');
      return next;
    }),
  };

  const tools = {
    getDefinitions: jest.fn().mockReturnValue([]),
    execute: jest.fn().mockResolvedValue({ ok: true, data: { stock: 3 } }),
  };

  const log = {
    logRoundStart: jest.fn(),
    logReasoning: jest.fn(),
    logTextResponse: jest.fn(),
    logToolCalls: jest.fn(),
    logToolResult: jest.fn(),
    logFinalAnswer: jest.fn(),
    logError: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
  const aiLog = { startChat: jest.fn().mockResolvedValue(log) };
  const websocket = { emitToUser: jest.fn() };

  const service = new AiService(
    aiClient as any,
    tools as any,
    aiLog as any,
    conversations as any,
    websocket as any,
  );

  return {
    service,
    conversations,
    aiClient,
    completeContexts,
    tools,
    log,
    websocket,
  };
}

describe('AiService chat persistence', () => {
  it('persists every turn in order and replays previous history and tool results', async () => {
    const toolCall = {
      id: 'call_1',
      type: 'function',
      function: { name: 'get_overview', arguments: '{}' },
    };
    const assistantToolMessage = {
      role: 'assistant',
      content: null,
      tool_calls: [toolCall],
    };
    const { service, conversations, completeContexts, tools, websocket } =
      createHarness({
        history: [
          storedRow(1, {
            role: AiMessageRole.USER,
            type: AiMessageType.USER_MESSAGE,
            content: 'Old question',
          }),
          storedRow(2, { turnId: 1, content: 'Old answer' }),
        ],
        completions: [
          {
            id: 'r1',
            model: 'test-model',
            content: 'Checking data',
            reasoning: 'I should call the overview tool.',
            toolCalls: [toolCall],
            finishReason: 'tool_calls',
            usage: null,
            assistantMessage: assistantToolMessage,
          },
          {
            id: 'r2',
            model: 'test-model',
            content: 'Final answer',
            reasoning: null,
            toolCalls: [],
            finishReason: 'stop',
            usage: null,
            assistantMessage: { role: 'assistant', content: 'Final answer' },
          },
        ],
      });

    const result = await service.chat(user, 5, 'New question', 'req-123');

    expect(result).toEqual({ reply: 'Final answer', conversationId: 5 });

    const feedbackEvents = websocket.emitToUser.mock.calls.map(
      ([userId, event, payload]) => ({ userId, event, payload }),
    );
    expect(feedbackEvents.every((entry) => entry.userId === 42)).toBe(true);
    expect(feedbackEvents.every((entry) => entry.event === 'ai:agent-feedback')).toBe(
      true,
    );
    expect(
      feedbackEvents.map((entry) => entry.payload).map((payload) => ({
        conversationId: payload.conversationId,
        requestId: payload.requestId,
        step: payload.step,
        phase: payload.phase,
        status: payload.status,
        round: payload.round,
        toolName: payload.toolName,
        message: payload.message,
      })),
    ).toEqual([
      {
        conversationId: 5,
        requestId: 'req-123',
        step: 1,
        phase: 'started',
        status: 'active',
        round: 0,
        toolName: undefined,
        message: 'Analyse de votre demande…',
      },
      {
        conversationId: 5,
        requestId: 'req-123',
        step: 2,
        phase: 'thinking',
        status: 'active',
        round: 1,
        toolName: undefined,
        message:
          'Analyse de la question et sélection des données à consulter…',
      },
      {
        conversationId: 5,
        requestId: 'req-123',
        step: 3,
        phase: 'tool_call',
        status: 'active',
        round: 1,
        toolName: 'get_overview',
        message: "Appel de l'outil « Vue d'ensemble SmartStock »…",
      },
      {
        conversationId: 5,
        requestId: 'req-123',
        step: 4,
        phase: 'tool_result',
        status: 'done',
        round: 1,
        toolName: 'get_overview',
        message: "Outil « Vue d'ensemble SmartStock » terminé",
      },
      {
        conversationId: 5,
        requestId: 'req-123',
        step: 5,
        phase: 'thinking',
        status: 'active',
        round: 2,
        toolName: undefined,
        message: 'Analyse des résultats et préparation de la suite…',
      },
      {
        conversationId: 5,
        requestId: 'req-123',
        step: 6,
        phase: 'finalizing',
        status: 'active',
        round: 2,
        toolName: undefined,
        message: 'Rédaction de la réponse finale…',
      },
    ]);

    // First completion sees old history + the new user message.
    const firstMessages = completeContexts[0] as Array<{
      role: string;
      content?: string | null;
    }>;
    expect(firstMessages[0]).toMatchObject({ role: 'system' });
    expect(firstMessages[0].content).toContain('Ada Lovelace');
    expect(firstMessages[0].content).toContain('Manager');
    expect(firstMessages.slice(1)).toEqual([
      { role: 'user', content: 'Old question' },
      { role: 'assistant', content: 'Old answer' },
      { role: 'user', content: 'New question' },
    ]);

    // Second completion includes the assistant tool call and tool result.
    const secondMessages = completeContexts[1];
    expect(secondMessages.slice(-2)).toEqual([
      assistantToolMessage,
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: JSON.stringify({ ok: true, data: { stock: 3 } }),
      },
    ]);

    expect(tools.execute).toHaveBeenCalledWith('get_overview', '{}', {
      userId: 42,
    });

    const appended = conversations.appendMessage.mock.calls.map(
      ([conversationId, input]) => ({ conversationId, ...input }),
    );
    expect(
      appended.map((entry) => ({
        conversationId: entry.conversationId,
        sequence: entry.sequence,
        role: entry.role,
        type: entry.type,
        content: entry.content ?? null,
        toolCallId: entry.toolCallId ?? null,
        toolName: entry.toolName ?? null,
      })),
    ).toEqual([
      {
        conversationId: 5,
        sequence: 3,
        role: AiMessageRole.USER,
        type: AiMessageType.USER_MESSAGE,
        content: 'New question',
        toolCallId: null,
        toolName: null,
      },
      {
        conversationId: 5,
        sequence: 4,
        role: AiMessageRole.ASSISTANT,
        type: AiMessageType.REASONING,
        content: 'I should call the overview tool.',
        toolCallId: null,
        toolName: null,
      },
      {
        conversationId: 5,
        sequence: 5,
        role: AiMessageRole.ASSISTANT,
        type: AiMessageType.ASSISTANT_MESSAGE,
        content: 'Checking data',
        toolCallId: null,
        toolName: null,
      },
      {
        conversationId: 5,
        sequence: 6,
        role: AiMessageRole.ASSISTANT,
        type: AiMessageType.TOOL_CALL,
        content: null,
        toolCallId: 'call_1',
        toolName: 'get_overview',
      },
      {
        conversationId: 5,
        sequence: 7,
        role: AiMessageRole.TOOL,
        type: AiMessageType.TOOL_RESULT,
        content: JSON.stringify({ ok: true, data: { stock: 3 } }),
        toolCallId: 'call_1',
        toolName: 'get_overview',
      },
      {
        conversationId: 5,
        sequence: 8,
        role: AiMessageRole.ASSISTANT,
        type: AiMessageType.FINAL_MESSAGE,
        content: 'Final answer',
        toolCallId: null,
        toolName: null,
      },
    ]);

    expect(conversations.cacheHistory).toHaveBeenCalledTimes(1);
    const cached = conversations.cacheHistory.mock.calls[0][1];
    expect(cached.map((row: StoredAiMessage) => row.sequence)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(conversations.touchConversation).toHaveBeenCalledWith(5);
  });

  it('invalidates the cache and does not touch the conversation when the provider fails', async () => {
    const { service, conversations, log, websocket } = createHarness({
      completions: [],
    });

    await expect(service.chat(user, 5, 'Hello')).rejects.toThrow(
      'Unexpected extra completion call',
    );

    const feedbackEvents = websocket.emitToUser.mock.calls.map(
      ([, , payload]) => payload,
    );
    expect(feedbackEvents.at(-1)).toMatchObject({
      conversationId: 5,
      phase: 'error',
      status: 'error',
      message: "L'analyse a échoué. Veuillez réessayer.",
    });
    expect(conversations.invalidateHistoryCache).toHaveBeenCalledWith(5);
    expect(conversations.cacheHistory).not.toHaveBeenCalled();
    expect(conversations.touchConversation).not.toHaveBeenCalled();
    expect(log.logError).toHaveBeenCalled();
    expect(log.close).toHaveBeenCalled();
  });
});
