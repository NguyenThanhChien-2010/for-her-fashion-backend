import type {
  BirthdaySourceEvidence,
  BirthdayVerificationInput,
  BirthdayVerificationResult,
} from './birthday-verification.types';

export function resolveBirthdayVerification(
  input: BirthdayVerificationInput,
  evidence?: BirthdaySourceEvidence | null,
): BirthdayVerificationResult {
  const pending: BirthdayVerificationResult = {
    sourceCustomerId: input.sourceCustomerId,
    birthdayYear: input.birthdayYear,
    status: 'PENDING',
  };

  // Invalid verification identity.
  if (
    typeof input.sourceCustomerId !== 'string' ||
    input.sourceCustomerId.trim().length === 0 ||
    !Number.isInteger(input.birthdayYear) ||
    input.birthdayYear <= 0
  ) {
    return pending;
  }

  // Missing evidence must never grant a discount.
  if (!evidence) {
    return pending;
  }

  // Evidence must belong to the same customer.
  if (
    evidence.sourceCustomerId !==
    input.sourceCustomerId
  ) {
    return pending;
  }

  // Evidence must belong to the same birthday cycle.
  if (
    evidence.birthdayYear !== input.birthdayYear
  ) {
    return pending;
  }

  // Unreliable evidence cannot confirm usage.
  if (evidence.reliable !== true) {
    return pending;
  }

  // Confirmed usage is sufficient to reject.
  // The remaining source records do not need
  // to be retrieved to establish this result.
  if (evidence.birthdayUsed === true) {
    return {
      ...pending,
      status: 'USED',
    };
  }

  // CLEAR requires complete reconciliation.
  if (evidence.complete !== true) {
    return pending;
  }

  // Unknown or missing usage information.
  if (evidence.birthdayUsed !== false) {
    return pending;
  }

  // Reliable and complete source verification.
  return {
    ...pending,
    status: 'CLEAR',
  };
}