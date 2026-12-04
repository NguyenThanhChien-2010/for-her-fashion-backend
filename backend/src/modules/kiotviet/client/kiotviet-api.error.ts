export class KiotVietApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryable = false,
    readonly outcomeUnknown = false,
  ) {
    super(message);
    this.name = 'KiotVietApiError';
  }
}
