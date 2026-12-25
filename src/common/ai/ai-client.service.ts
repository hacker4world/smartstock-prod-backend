import { Inject, Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import { AI_CONFIG } from './ai.config';
import type { AiConfig } from './ai.config';
import {
  AiChunk,
  AiCompletionOptions,
  AiCompletionResult,
  AiMessage,
  AiToolCall,
  toChatCompletionTool,
} from './ai.types';

/**
 * Thin wrapper around the OpenAI SDK.
 *
 * Responsibilities:
 * - own the configured SDK client (base URL, API key, model, retries, timeout)
 * - expose a normalized `complete`/`stream` API for the agent layer
 *
 * The client is created lazily so the application can start without AI
 * credentials; a clear error is raised on first use when `AI_API_KEY` is
 * missing.
 */
@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);
  private instance: OpenAI | null = null;

  constructor(@Inject(AI_CONFIG) private readonly config: AiConfig) {}

  /** Default model configured through `AI_MODEL`. */
  get model(): string {
    return this.config.model;
  }

  /** Configured OpenAI-compatible base URL. */
  get baseUrl(): string {
    return this.config.baseUrl;
  }

  /** Raw SDK client, for features not yet covered by this wrapper. */
  get client(): OpenAI {
    if (!this.instance) {
      if (!this.config.apiKey) {
        throw new Error(
          'AI_API_KEY is not configured. Set it in the environment before using the AI agent.',
        );
      }

      this.instance = new OpenAI({
        apiKey: this.config.apiKey,
        baseURL: this.config.baseUrl,
        timeout: this.config.timeoutMs,
        maxRetries: this.config.maxRetries,
      });

      this.logger.debug(
        `AI client initialized (baseUrl=${this.config.baseUrl}, model=${this.config.model})`,
      );
    }

    return this.instance;
  }

  /**
   * Runs a single non-streaming chat completion.
   *
   * The returned `assistantMessage` can be appended to the conversation and
   * `toolCalls` tells the agent loop which tool handlers to run next.
   */
  async complete(
    messages: AiMessage[],
    options: AiCompletionOptions = {},
  ): Promise<AiCompletionResult> {
    const completion = await this.client.chat.completions.create(
      this.buildRequest(messages, options),
    );

    // Some OpenAI-compatible servers (notably LM Studio) answer misrouted or
    // malformed requests with HTTP 200 and an `{ error: ... }` body instead of
    // proper choices, so validate the payload before reading it.
    const raw = completion as unknown as {
      choices?: unknown;
      error?: unknown;
    };
    if (!Array.isArray(raw.choices)) {
      const detail =
        typeof raw.error === 'string'
          ? raw.error
          : raw.error !== undefined
            ? JSON.stringify(raw.error)
            : 'response contained no "choices" array';
      throw new Error(
        `AI provider returned an invalid chat completion response from ${this.config.baseUrl}: ${detail}`,
      );
    }

    const choice = completion.choices[0];
    if (!choice) {
      throw new Error('AI provider returned no completion choices.');
    }

    const message = choice.message;

    return {
      id: completion.id,
      model: completion.model,
      content: message.content ?? null,
      reasoning: this.extractReasoning(message),
      toolCalls: this.extractToolCalls(message.tool_calls),
      finishReason: choice.finish_reason ?? null,
      usage: completion.usage ?? null,
      assistantMessage: message as AiCompletionResult['assistantMessage'],
    };
  }

  /**
   * Runs a streaming chat completion and returns the chunk iterator.
   *
   * Callers are responsible for accumulating content and tool call deltas.
   */
  async stream(
    messages: AiMessage[],
    options: AiCompletionOptions = {},
  ): Promise<AsyncIterable<AiChunk>> {
    return this.client.chat.completions.create({
      ...this.buildRequest(messages, options),
      stream: true,
    });
  }

  private buildRequest(
    messages: AiMessage[],
    options: AiCompletionOptions,
  ): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
    return {
      model: options.model ?? this.config.model,
      messages,
      ...(options.tools?.length
        ? { tools: options.tools.map(toChatCompletionTool) }
        : {}),
      ...(options.toolChoice ? { tool_choice: options.toolChoice } : {}),
      ...(options.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
      ...(options.maxOutputTokens !== undefined
        ? { max_completion_tokens: options.maxOutputTokens }
        : {}),
      ...(options.responseFormat
        ? { response_format: options.responseFormat }
        : {}),
    };
  }

  /**
   * Reads provider-specific reasoning text that lives beside `content`.
   * LM Studio uses `reasoning_content`; some other servers use `reasoning`.
   */
  private extractReasoning(message: unknown): string | null {
    if (!message || typeof message !== 'object') {
      return null;
    }
    const record = message as Record<string, unknown>;
    const value = record.reasoning_content ?? record.reasoning;
    if (typeof value === 'string' && value.trim() !== '') {
      return value;
    }
    return null;
  }

  private extractToolCalls(
    toolCalls: OpenAI.Chat.Completions.ChatCompletionMessage['tool_calls'],
  ): AiToolCall[] {
    return (toolCalls ?? []).filter(
      (call): call is AiToolCall => call.type === 'function',
    );
  }
}
