import type OpenAI from 'openai';

/**
 * Public types used by the AI layer.
 *
 * They are thin aliases over the OpenAI SDK types so the rest of the
 * application (agent loop, tools, controllers) never imports the SDK directly
 * and can be migrated to another compatible provider without touching feature
 * code.
 */

export type AiMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export type AiAssistantMessage =
  OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam;

export type AiToolCall =
  OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall;

export type AiToolChoice =
  OpenAI.Chat.Completions.ChatCompletionToolChoiceOption;

export type AiResponseFormat =
  OpenAI.Chat.Completions.ChatCompletionCreateParams['response_format'];

export type AiChunk = OpenAI.Chat.Completions.ChatCompletionChunk;

export type AiUsage = NonNullable<
  OpenAI.Chat.Completions.ChatCompletion['usage']
>;

export type AiFinishReason = NonNullable<
  OpenAI.Chat.Completions.ChatCompletion.Choice['finish_reason']
>;

/**
 * Declaration of a tool the model may call.
 *
 * This is the description half of a tool. The executable half (name + handler)
 * will be added when the agent loop is implemented.
 */
export interface AiToolDefinition {
  /** Unique function name exposed to the model. */
  name: string;
  /** Human readable description of what the tool does and when to use it. */
  description: string;
  /** JSON Schema describing the tool arguments. */
  parameters: Record<string, unknown>;
}

export interface AiCompletionOptions {
  /** Overrides the configured default model for this request. */
  model?: string;
  /** Tools the model is allowed to call. */
  tools?: AiToolDefinition[];
  /** Controls whether/which tool the model must call. */
  toolChoice?: AiToolChoice;
  /** Sampling temperature. Omitted when undefined so the provider default applies. */
  temperature?: number;
  /** Upper bound on generated tokens (`max_completion_tokens`). */
  maxOutputTokens?: number;
  /** Structured output configuration. */
  responseFormat?: AiResponseFormat;
}

/**
 * Normalized result of a chat completion, shaped for an agent loop:
 * the assistant message can be appended to the conversation as-is and
 * `toolCalls` tells the loop which handlers to execute next.
 */
export interface AiCompletionResult {
  id: string;
  model: string;
  content: string | null;
  /**
   * Provider-supplied chain of thought, when exposed separately from
   * `content` (e.g. LM Studio's `reasoning_content` for Qwen/DeepSeek).
   */
  reasoning: string | null;
  toolCalls: AiToolCall[];
  finishReason: AiFinishReason | null;
  usage: AiUsage | null;
  /** Assistant message ready to be pushed back into the message history. */
  assistantMessage: AiAssistantMessage;
}

/**
 * Converts a tool declaration into the SDK's chat completion tool format.
 */
export function toChatCompletionTool(
  tool: AiToolDefinition,
): OpenAI.Chat.Completions.ChatCompletionTool {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}
