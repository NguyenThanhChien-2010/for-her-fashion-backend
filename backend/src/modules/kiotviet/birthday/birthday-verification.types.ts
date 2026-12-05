export type BirthdayVerificationStatus =
  | 'CLEAR'
  | 'USED'
  | 'PENDING';

export interface BirthdayVerificationInput {
  sourceCustomerId: string;
  birthdayYear: number;
}

export interface BirthdayVerificationResult
  extends BirthdayVerificationInput {
  status: BirthdayVerificationStatus;
}

export interface BirthdaySourceEvidence {
  sourceCustomerId: string;
  birthdayYear: number;

  /**
   * Whether all relevant source records have
   * been retrieved and reconciled.
   */
  complete: boolean;

  /**
   * Whether the source data can reliably
   * identify birthday promotion usage.
   */
  reliable: boolean;

  /**
   * Confirmed use of the birthday promotion
   * for this customer and birthday cycle.
   */
  birthdayUsed: boolean | null;
}