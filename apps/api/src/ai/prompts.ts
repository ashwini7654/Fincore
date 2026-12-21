/**
 * Versioned prompt templates for FinCore LLM orchestration.
 * Templates are treated as reviewed software artifacts with explicit owners,
 * version identifiers, and token budgets.
 */

export interface PromptTemplate {
  id: string;
  version: string;
  owner: string;
  description: string;
  maxTokens: number;
  systemInstruction: string;
  outputSchemaVersion: string;
}

export const PROMPT_TEMPLATES: Record<string, PromptTemplate> = {
  "fincore.transaction-summary": {
    id: "fincore.transaction-summary",
    version: "1.0.0",
    owner: "fincore-platform",
    description:
      "Summarizes simulated wallet activity and highlights pending, failed, or reversed transfers.",
    maxTokens: 400,
    systemInstruction:
      "You are the FinCore assistant. Summarize ONLY the supplied synthetic wallet and transaction context. Return strict JSON matching the output schema. Never fabricate balances, account numbers, or proof of fraud.",
    outputSchemaVersion: "1.0.0",
  },
  "fincore.dispute-triage": {
    id: "fincore.dispute-triage",
    version: "1.0.0",
    owner: "fincore-operations",
    description:
      "Structures a dispute review checklist from synthetic dispute and payment records (decision support only).",
    maxTokens: 450,
    systemInstruction:
      "You are assisting FinCore dispute analysts. Provide structured triage notes grounded ONLY in supplied synthetic records. Clearly state that outputs are decision support, not binding decisions.",
    outputSchemaVersion: "1.0.0",
  },
  "fincore.transfer-explainer": {
    id: "fincore.transfer-explainer",
    version: "1.0.0",
    owner: "fincore-platform",
    description:
      "Explains transfer status, holds, reversals, and error messages in plain language.",
    maxTokens: 350,
    systemInstruction:
      "Explain FinCore transfer lifecycle states clearly without exposing internal secrets or stack traces. Ground every claim in the supplied record context.",
    outputSchemaVersion: "1.0.0",
  },
};

export function listPromptMetadata() {
  return Object.values(PROMPT_TEMPLATES).map(
    ({ id, version, owner, description, maxTokens, outputSchemaVersion }) => ({
      id,
      version,
      owner,
      description,
      maxTokens,
      outputSchemaVersion,
    })
  );
}

