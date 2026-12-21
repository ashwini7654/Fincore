import { z } from "zod";

export const aiAssistRequestSchema = z.object({
  promptId: z
    .enum([
      "fincore.transaction-summary",
      "fincore.dispute-triage",
      "fincore.transfer-explainer",
    ])
    .default("fincore.transaction-summary"),
  question: z
    .string()
    .trim()
    .min(3, "Question must be at least 3 characters.")
    .max(600, "Question must be 600 characters or fewer."),
  walletId: z.string().trim().min(1).max(64).optional(),
  disputeId: z.string().trim().min(1).max(64).optional(),
  transferId: z.string().trim().min(1).max(64).optional(),
});

export type AiAssistRequest = z.infer<typeof aiAssistRequestSchema>;

export const aiStructuredOutputSchema = z.object({
  summary: z.string().min(1).max(1000),
  keyPoints: z.array(z.string().min(1).max(300)).min(1).max(8),
  riskNote: z.string().max(400),
  recommendedNextAction: z.string().min(1).max(300),
  groundedRecordIds: z.array(z.string()).max(20),
  disclaimer: z.string().min(1).max(300),
});

export type AiStructuredOutput = z.infer<typeof aiStructuredOutputSchema>;

