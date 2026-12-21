import { z } from "zod";

/**
 * Client-side Zod validation schemas.
 * NOTE: Client-side validation improves UX only. Authoritative business rules,
 * balance checks, idempotency, and authorization MUST be enforced server-side
 * in `apps/api` (Assessments 02, 04, and 07).
 */

export const MAX_SIMULATED_TRANSFER_DOLLARS = 25000;

export const transferSchema = z.object({
  sourceWalletId: z.string().min(1, "Select a source wallet."),
  beneficiaryId: z.string().min(1, "Select a beneficiary."),
  amount: z
    .string()
    .trim()
    .min(1, "Enter an amount.")
    .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
      message: "Enter a valid positive amount with up to 2 decimal places.",
    })
    .transform((val) => Number(val))
    .refine((num) => Number.isFinite(num) && num > 0, {
      message: "Amount must be greater than 0.",
    })
    .refine((num) => num <= MAX_SIMULATED_TRANSFER_DOLLARS, {
      message: `Maximum single simulated transfer is $${MAX_SIMULATED_TRANSFER_DOLLARS.toLocaleString()}.`,
    }),
  description: z
    .string()
    .trim()
    .min(3, "Add a short memo (at least 3 characters).")
    .max(120, "Memo must be 120 characters or fewer."),
  simulateFailure: z.boolean().optional().default(false),
});

export type TransferInput = z.input<typeof transferSchema>;
export type TransferValidated = z.output<typeof transferSchema>;

export const beneficiarySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Beneficiary name must be at least 2 characters.")
    .max(60, "Beneficiary name must be 60 characters or fewer."),
  institution: z
    .string()
    .trim()
    .min(2, "Institution name is required.")
    .max(60, "Institution name must be 60 characters or fewer."),
  accountMask: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Enter the last 4 digits of a synthetic account."),
  currency: z.enum(["USD", "EUR", "GBP"]),
});

export type BeneficiaryInput = z.infer<typeof beneficiarySchema>;

export const disputeSchema = z.object({
  transactionId: z.string().min(1, "Select a transaction to dispute."),
  reason: z.enum([
    "Unauthorized transaction",
    "Duplicate charge",
    "Incorrect amount",
    "Service not received",
    "Pending hold expired",
  ]),
  description: z
    .string()
    .trim()
    .min(15, "Provide at least 15 characters describing the issue.")
    .max(500, "Description must be 500 characters or fewer."),
});

export type DisputeInput = z.infer<typeof disputeSchema>;

export const assistantPromptSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(2, "Enter a question for the FinCore Assistant.")
    .max(500, "Questions must be 500 characters or fewer."),
});

export const assistantCorrectionSchema = z.object({
  correctionNote: z
    .string()
    .trim()
    .min(5, "Share at least 5 characters explaining the correction.")
    .max(400, "Correction note must be 400 characters or fewer."),
});

