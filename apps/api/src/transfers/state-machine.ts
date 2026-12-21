/**
 * Explicit transfer lifecycle state machine.
 * Illegal transitions (e.g., failed -> posted or reversed -> posted) are rejected.
 */

export type TransferState =
  | "initiated"
  | "pending"
  | "posted"
  | "failed"
  | "reversed";

const ALLOWED_TRANSITIONS: Record<TransferState, ReadonlySet<TransferState>> = {
  initiated: new Set<TransferState>(["pending", "failed"]),
  pending: new Set<TransferState>(["posted", "failed"]),
  posted: new Set<TransferState>(["reversed"]),
  failed: new Set<TransferState>([]),
  reversed: new Set<TransferState>([]),
};

export function canTransitionTransfer(
  from: TransferState,
  to: TransferState
): boolean {
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function assertTransferTransition(
  from: TransferState,
  to: TransferState
): void {
  if (!canTransitionTransfer(from, to)) {
    throw new Error(`Invalid transfer state transition: ${from} -> ${to}`);
  }
}

