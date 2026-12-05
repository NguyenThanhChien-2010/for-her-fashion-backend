export const ORDER_PLACEMENT_IDEMPOTENCY_SCOPE =
  'orders.create';

export const ORDER_NOTE_MAX_LENGTH = 500;

export const ORDER_IDEMPOTENCY_KEY_MIN_LENGTH = 16;

export const ORDER_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

// Technical retention marker for successful order creation.
// Production retention and privacy policy require approval.
export const ORDER_DURABLE_REPLAY_EXPIRES_AT =
  '9999-01-01T00:00:00.000Z';
