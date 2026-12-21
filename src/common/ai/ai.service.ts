import { Injectable } from '@nestjs/common';
import { AiClientService } from './ai-client.service';
import { buildSmartStockSystemPrompt } from './ai.system-prompt';
import type { AiMessage } from './ai.types';
import { SmartStockToolsService } from './tools/smartstock-tools.service';

export interface ChatResult {
  reply: string;
}

const MAX_TOOL_ROUNDS = 6;

/**
 * SmartStock AI assistant.
 *
 * Runs a bounded chat-completions tool loop: the model may call the
 * read-only SmartStock tools, receives their results as structured tool
 * messages, and then produces the final answer.
 */
@Injectable()
export class AiService {
  constructor(
    private readonly aiClient: AiClientService,
    private readonly tools: SmartStockToolsService,
  ) {}

  async chat(message: string): Promise<ChatResult> {
    const messages: AiMessage[] = [
      { role: 'system', content: buildSmartStockSystemPrompt() },
      { role: 'user', content: message },
    ];

    const toolDefinitions = this.tools.getDefinitions();

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
      const result = await this.aiClient.complete(messages, {
        tools: toolDefinitions,
      });

      if (result.toolCalls.length === 0) {
        return { reply: result.content?.trim() ?? '' };
      }

      if (round === MAX_TOOL_ROUNDS) {
        return {
          reply:
            result.content?.trim() ||
            'I could not finish gathering the data within the allowed number of steps. Please narrow the question and try again.',
        };
      }

      messages.push(result.assistantMessage);

      for (const toolCall of result.toolCalls) {
        const output = await this.tools.execute(
          toolCall.function.name,
          toolCall.function.arguments,
        );
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify(output),
        });
      }
    }

    return { reply: '' };
  }
}
