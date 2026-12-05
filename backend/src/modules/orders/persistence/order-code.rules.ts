import { randomBytes } from 'node:crypto';

export const ORDER_CODE_PREFIX = 'FH';

export const ORDER_CODE_MAX_LENGTH = 30;

export const ORDER_CODE_RANDOM_BYTES = 8;

export const ORDER_CODE_TIME_ZONE =
  'Asia/Ho_Chi_Minh';

const dateFormatter = new Intl.DateTimeFormat(
  'en-GB',
  {
    timeZone: ORDER_CODE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  },
);

export function formatOrderCodeDate(
  createdAt: Date,
): string {
  if (
    !(createdAt instanceof Date) ||
    !Number.isFinite(createdAt.getTime())
  ) {
    throw new RangeError(
      'Invalid order creation date.',
    );
  }

  const parts =
    dateFormatter.formatToParts(createdAt);

  const year = parts.find(
    (part) => part.type === 'year',
  )?.value;

  const month = parts.find(
    (part) => part.type === 'month',
  )?.value;

  const day = parts.find(
    (part) => part.type === 'day',
  )?.value;

  if (
    !year ||
    !month ||
    !day ||
    !/^[0-9]{4}$/.test(year) ||
    !/^[0-9]{2}$/.test(month) ||
    !/^[0-9]{2}$/.test(day)
  ) {
    throw new RangeError(
      'Unable to format order creation date.',
    );
  }

  return `${year}${month}${day}`;
}

export function generateOrderCode(
  createdAt: Date = new Date(),
): string {
  const datePart =
    formatOrderCodeDate(createdAt);

  const randomPart = randomBytes(
    ORDER_CODE_RANDOM_BYTES,
  )
    .toString('hex')
    .toUpperCase();

  const code =
    `${ORDER_CODE_PREFIX}${datePart}${randomPart}`;

  if (code.length > ORDER_CODE_MAX_LENGTH) {
    throw new RangeError(
      'Generated order code exceeds schema limit.',
    );
  }

  return code;
}
