import { buildProviderMessages, StoredAiMessage } from './conversation.types';
import { AiMessageRole, AiMessageType } from './entities/ai-message.entity';

function row(
  sequence: number,
  overrides: Partial<StoredAiMessage>,
): StoredAiMessage {
  return {
    id: sequence,
    conversationId: 1,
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

describe('buildProviderMessages', () => {
  it('replays user, tool calls, tool results and final answers in order while skipping reasoning', () => {
    const history: StoredAiMessage[] = [
      row(1, {
        role: AiMessageRole.USER,
        type: AiMessageType.USER_MESSAGE,
        content: 'How is stock?',
      }),
      row(2, {
        turnId: 1,
        type: AiMessageType.REASONING,
        content: 'Internal reasoning',
      }),
      row(3, {
        turnId: 1,
        type: AiMessageType.ASSISTANT_MESSAGE,
        content: 'Let me check.',
      }),
      row(4, {
        turnId: 1,
        type: AiMessageType.TOOL_CALL,
        toolCallId: 'call_1',
        toolName: 'get_overview',
        toolArguments: '{}',
      }),
      row(5, {
        turnId: 1,
        type: AiMessageType.TOOL_CALL,
        toolCallId: 'call_2',
        toolName: 'get_stock_health',
        toolArguments: '{"limit":5}',
      }),
      row(6, {
        turnId: 1,
        role: AiMessageRole.TOOL,
        type: AiMessageType.TOOL_RESULT,
        toolCallId: 'call_1',
        toolName: 'get_overview',
        content: '{"ok":true}',
      }),
      row(7, {
        turnId: 1,
        role: AiMessageRole.TOOL,
        type: AiMessageType.TOOL_RESULT,
        toolCallId: 'call_2',
        toolName: 'get_stock_health',
        content: '{"ok":true,"data":[]}',
      }),
      row(8, { turnId: 2, content: 'All good.' }),
      row(9, {
        role: AiMessageRole.USER,
        type: AiMessageType.USER_MESSAGE,
        content: 'Thanks',
      }),
      row(10, { turnId: 3, content: 'You are welcome.' }),
    ];

    const messages = buildProviderMessages(history);

    expect(messages).toEqual([
      { role: 'user', content: 'How is stock?' },
      {
        role: 'assistant',
        content: 'Let me check.',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'get_overview', arguments: '{}' },
          },
          {
            id: 'call_2',
            type: 'function',
            function: {
              name: 'get_stock_health',
              arguments: '{"limit":5}',
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: '{"ok":true}',
      },
      {
        role: 'tool',
        tool_call_id: 'call_2',
        content: '{"ok":true,"data":[]}',
      },
      { role: 'assistant', content: 'All good.' },
      { role: 'user', content: 'Thanks' },
      { role: 'assistant', content: 'You are welcome.' },
    ]);
  });

  it('emits null content when an assistant tool-call turn has no text', () => {
    const messages = buildProviderMessages([
      row(1, {
        role: AiMessageRole.USER,
        type: AiMessageType.USER_MESSAGE,
        content: 'Question',
      }),
      row(2, {
        turnId: 1,
        type: AiMessageType.TOOL_CALL,
        toolCallId: 'call_1',
        toolName: 'get_overview',
        toolArguments: '{}',
      }),
      row(3, {
        turnId: 1,
        role: AiMessageRole.TOOL,
        type: AiMessageType.TOOL_RESULT,
        toolCallId: 'call_1',
        content: '{}',
      }),
      row(4, { turnId: 2, content: 'Done' }),
    ]);

    expect(messages[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'call_1',
          type: 'function',
          function: { name: 'get_overview', arguments: '{}' },
        },
      ],
    });
  });
});
