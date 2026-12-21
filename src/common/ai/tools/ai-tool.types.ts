import type { z } from 'zod';

export interface AgentToolContext {
  /** Signed-in account id, when the request is authenticated. */
  userId?: number;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  schema: z.ZodType;
  readOnly: boolean;
  execute(
    input: Record<string, unknown>,
    context: AgentToolContext,
  ): Promise<unknown>;
}

export class AgentToolError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'AgentToolError';
  }
}
