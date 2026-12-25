export const AI_AGENT_FEEDBACK_EVENT = 'ai:agent-feedback';

export type AiAgentFeedbackPhase =
  | 'started'
  | 'thinking'
  | 'tool_call'
  | 'tool_result'
  | 'finalizing'
  | 'error';

export type AiAgentFeedbackStatus = 'active' | 'done' | 'error';

/**
 * Real-time progress event emitted to the account that started an AI chat
 * request. Each event documents one step of the agent loop before the final
 * HTTP response is returned.
 */
export interface AiAgentFeedbackPayload {
  conversationId: number;
  requestId: string;
  /** Monotonic step counter scoped to one chat request. */
  step: number;
  phase: AiAgentFeedbackPhase;
  status: AiAgentFeedbackStatus;
  round: number;
  message: string;
  toolName?: string;
  toolLabel?: string;
  toolArguments?: string;
  detail?: string;
  timestamp: string;
}

const TOOL_LABELS: Record<string, string> = {
  get_overview: "Vue d'ensemble SmartStock",
  list_reference_data: 'Données de référence',
  search_products: 'Recherche de produits',
  get_product: 'Fiche produit',
  get_warehouse_stock: "Stock d'un dépôt",
  get_stock_health: 'Santé des stocks',
  get_stock_movements: 'Mouvements de stock',
  list_records: 'Liste des enregistrements',
  get_record: "Détail d'un enregistrement",
  list_documents: 'Liste des documents',
  read_document: "Lecture d'un document",
  generate_document: "Génération d'un document",
};

export function getToolLabel(toolName: string): string {
  return TOOL_LABELS[toolName] ?? toolName;
}

export function formatToolArguments(
  rawArguments: string | undefined,
): string | undefined {
  if (!rawArguments) return undefined;
  const trimmed = rawArguments.trim();
  if (!trimmed || trimmed === '{}') return undefined;

  try {
    const serialized = JSON.stringify(JSON.parse(trimmed));
    return serialized.length > 500
      ? `${serialized.slice(0, 500)}…`
      : serialized;
  } catch {
    return trimmed.length > 500 ? `${trimmed.slice(0, 500)}…` : trimmed;
  }
}
