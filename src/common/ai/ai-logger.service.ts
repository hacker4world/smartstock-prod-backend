import { Injectable, Logger } from '@nestjs/common';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { AiToolCall } from './ai.types';

const MAX_FOLDER_NAME_LENGTH = 80;
const MAX_CONSOLE_BLOCK_LENGTH = 2000;
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Turns a user message into a safe cross-platform folder name.
 *
 * Keeps the message readable so logs can be found by what the user asked,
 * while stripping characters Windows/Unix reject in directory names.
 */
export function sanitizeLogFolderName(message: string): string {
  let name = message
    .normalize('NFKC')
    // Control characters are invalid in file names.
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    // Windows-forbidden path characters.
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // Windows disallows leading/trailing dots and trailing spaces.
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '');

  if (!name) {
    name = 'empty-message';
  }

  if (name.length > MAX_FOLDER_NAME_LENGTH) {
    name = name.slice(0, MAX_FOLDER_NAME_LENGTH).trim().replace(/[.\s]+$/, '');
    if (!name) {
      name = 'message';
    }
  }

  if (WINDOWS_RESERVED_NAME.test(name)) {
    name = `${name}_`;
  }

  return name;
}

function timestampSlug(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return value;
    }
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return value;
    }
  }

  try {
    const json = JSON.stringify(value, null, 2);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

function preview(text: string, max = MAX_CONSOLE_BLOCK_LENGTH): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}... [truncated ${text.length - max} chars; full content in log file]`;
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? `${error.name}: ${error.message}`;
  }
  return String(error);
}

/**
 * One chat transcript. Every method writes both to the Nest console logger and
 * (synchronously ordered) to the session's log file.
 */
export class AiChatLogSession {
  private writeChain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly logger: Logger,
    readonly filePath: string,
    readonly userMessage: string,
  ) {}

  private append(text: string): void {
    this.writeChain = this.writeChain
      .then(() => appendFile(this.filePath, text, 'utf8'))
      .catch((error: unknown) => {
        this.logger.error(
          `Failed to append to AI log file ${this.filePath}: ${formatError(error)}`,
        );
      });
  }

  logRoundStart(
    round: number,
    totalRounds: number,
    model: string,
    messageCount: number,
  ): void {
    this.logger.log(
      `[round ${round}/${totalRounds}] Sending request to model "${model}" (${messageCount} messages in context)`,
    );
    this.append(
      `\n[${nowIso()}] ROUND ${round}/${totalRounds} - REQUEST\n` +
        `model: ${model}\n` +
        `context messages: ${messageCount}\n`,
    );
  }

  logReasoning(round: number, reasoning: string | null): void {
    const content = reasoning?.trim() ? reasoning.trim() : '(no reasoning returned)';
    this.logger.log(`[round ${round}] REASONING:\n${preview(content)}`);
    this.append(`\n[${nowIso()}] ROUND ${round} - REASONING\n${content}\n`);
  }

  logTextResponse(
    round: number,
    content: string | null,
    finishReason: string | null,
    usage: unknown,
  ): void {
    const text = content?.trim() ? content.trim() : '(no text content)';
    this.logger.log(
      `[round ${round}] TEXT RESPONSE${finishReason ? ` (finish_reason: ${finishReason})` : ''}:\n${preview(text)}`,
    );
    this.append(
      `\n[${nowIso()}] ROUND ${round} - TEXT RESPONSE\n` +
        `${text}\n` +
        `finish_reason: ${finishReason ?? 'null'}\n` +
        `usage: ${usage ? safeStringify(usage) : 'null'}\n`,
    );
  }

  logToolCalls(round: number, toolCalls: AiToolCall[]): void {
    if (toolCalls.length === 0) {
      this.logger.log(`[round ${round}] TOOL CALLS: none`);
      this.append(`\n[${nowIso()}] ROUND ${round} - TOOL CALLS: none\n`);
      return;
    }

    this.logger.log(
      `[round ${round}] TOOL CALLS (${toolCalls.length}):\n` +
        toolCalls
          .map(
            (call) =>
              `- ${call.function.name} (id: ${call.id}) args: ${call.function.arguments}`,
          )
          .join('\n'),
    );

    const blocks = toolCalls
      .map(
        (call) =>
          `- id: ${call.id}\n` +
          `  name: ${call.function.name}\n` +
          `  arguments: ${safeStringify(call.function.arguments)}`,
      )
      .join('\n');
    this.append(
      `\n[${nowIso()}] ROUND ${round} - TOOL CALLS (${toolCalls.length})\n${blocks}\n`,
    );
  }

  logToolResult(round: number, toolCall: AiToolCall, output: unknown): void {
    const name = toolCall.function.name;
    const formatted = safeStringify(output);
    this.logger.log(
      `[round ${round}] TOOL RESULT ${name} (id: ${toolCall.id}):\n${preview(formatted)}`,
    );
    this.append(
      `\n[${nowIso()}] ROUND ${round} - TOOL RESULT "${name}" (id: ${toolCall.id})\n` +
        `arguments: ${safeStringify(toolCall.function.arguments)}\n` +
        `${formatted}\n`,
    );
  }

  logFinalAnswer(round: number, reply: string, note?: string): void {
    const content = reply.trim() ? reply : '(empty response)';
    this.logger.log(
      `[round ${round}] FINAL ASSISTANT MESSAGE${note ? ` (${note})` : ''}:\n${preview(content)}`,
    );
    this.append(
      `\n[${nowIso()}] FINAL ASSISTANT MESSAGE${note ? ` (${note})` : ''}\n` +
        `${content}\n`,
    );
  }

  logError(error: unknown): void {
    const formatted = formatError(error);
    this.logger.error(`Chat failed: ${formatted}`);
    this.append(`\n[${nowIso()}] ERROR\n${formatted}\n`);
  }

  /** Waits for all queued file writes and writes a closing marker. */
  async close(): Promise<void> {
    if (this.closed) {
      await this.writeChain;
      return;
    }
    this.closed = true;
    this.append(`\n[${nowIso()}] === END OF CHAT LOG ===\n`);
    await this.writeChain;
  }
}

/**
 * Creates a per-user-message transcript under `backend/ai-logs/<user message>/`.
 *
 * Every chat request gets its own timestamped `.log` file inside the folder
 * named after the message, so repeated identical questions never overwrite
 * earlier transcripts.
 */
@Injectable()
export class AiChatLoggerService {
  private readonly logger = new Logger('AiChatLogger');
  private readonly logsRoot = path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    'ai-logs',
  );

  async startChat(userMessage: string): Promise<AiChatLogSession> {
    const startedAt = new Date();
    const folderName = sanitizeLogFolderName(userMessage);
    const folderPath = path.join(this.logsRoot, folderName);
    const filePath = path.join(
      folderPath,
      `chat-${timestampSlug(startedAt)}.log`,
    );

    const header = [
      '='.repeat(80),
      'SmartStock AI chat log',
      `started: ${startedAt.toISOString()}`,
      `user message: ${JSON.stringify(userMessage)}`,
      '='.repeat(80),
      '',
      `[${nowIso()}] USER MESSAGE`,
      userMessage,
      '',
    ].join('\n');

    await mkdir(folderPath, { recursive: true });
    await writeFile(filePath, header, 'utf8');

    this.logger.log(`User message: ${JSON.stringify(userMessage)}`);
    this.logger.log(`Chat log file: ${filePath}`);

    return new AiChatLogSession(
      new Logger('AiAgent'),
      filePath,
      userMessage,
    );
  }
}
