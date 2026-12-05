import {
  BadRequestException,
} from '@nestjs/common';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../../common/errors/api-error';

import {
  hashIdempotencyRequest,
} from '../../../../common/services/idempotency.service';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../../common/validators/positive-int32-id';

import {
  MAX_VND_AMOUNT,
} from '../../../vouchers/voucher.rules';

import {
  ORDER_IDEMPOTENCY_KEY_MAX_LENGTH,
  ORDER_IDEMPOTENCY_KEY_MIN_LENGTH,
  ORDER_NOTE_MAX_LENGTH,
  ORDER_PLACEMENT_IDEMPOTENCY_SCOPE,
} from '../order-placement.constants';

import type {
  OrderPlacementRequestIdentity,
} from '../order-placement.types';

import type {
  OrderCreateDto,
} from '../dto/order-create.dto';

export interface OrderIdempotencyIdentity {
  subjectKey: string;
  scope: string;
  key: string;
  requestHash: string;
  request: OrderPlacementRequestIdentity;
}

function invalid(
  field: string,
  message: string,
): never {
  throw new BadRequestException(
    apiErrorPayload(
      ErrorCode.VALIDATION_ERROR,
      message,
      [
        {
          field,
          message,
        },
      ],
    ),
  );
}

export function readOrderIdempotencyKey(
  value: unknown,
): string {
  if (typeof value !== 'string') {
    return invalid(
      'Idempotency-Key',
      'Thiếu Idempotency-Key.',
    );
  }

  if (
    value.length <
      ORDER_IDEMPOTENCY_KEY_MIN_LENGTH ||
    value.length >
      ORDER_IDEMPOTENCY_KEY_MAX_LENGTH
  ) {
    return invalid(
      'Idempotency-Key',
      'Độ dài Idempotency-Key không hợp lệ.',
    );
  }

  // Accept visible ASCII characters.
  // Reject whitespace, control characters
  // and comma-separated duplicate headers.
  if (/[^!-+--~]/.test(value)) {
    return invalid(
      'Idempotency-Key',
      'Idempotency-Key chứa ký tự không hợp lệ.',
    );
  }

  return value;
}

export function createOrderRequestIdentity(
  input: Readonly<OrderCreateDto>,
): OrderPlacementRequestIdentity {
  if (
    typeof input.quoteId !== 'string' ||
    !POSITIVE_INT32_ID_PATTERN.test(
      input.quoteId,
    )
  ) {
    return invalid(
      'quoteId',
      'Mã báo giá thanh toán không hợp lệ.',
    );
  }

  if (
    !Number.isSafeInteger(
      input.confirmedTotalAmount,
    ) ||
    input.confirmedTotalAmount < 0 ||
    input.confirmedTotalAmount >
      MAX_VND_AMOUNT
  ) {
    return invalid(
      'confirmedTotalAmount',
      'Số tiền xác nhận không hợp lệ.',
    );
  }

  if (
    typeof input.confirmed !== 'boolean'
  ) {
    return invalid(
      'confirmed',
      'Giá trị xác nhận đặt hàng không hợp lệ.',
    );
  }

  if (
    input.note !== undefined &&
    (
      typeof input.note !== 'string' ||
      Array.from(input.note).length >
        ORDER_NOTE_MAX_LENGTH
    )
  ) {
    return invalid(
      'note',
      'Ghi chú đơn hàng không hợp lệ.',
    );
  }

  // Fixed property order provides a stable
  // request representation before hashing.
  return {
    quoteId: input.quoteId,

    confirmedTotalAmount:
      input.confirmedTotalAmount,

    confirmed: input.confirmed,

    note: input.note ?? null,
  };
}

export function buildOrderIdempotencyIdentity(
  userId: number,
  rawKey: unknown,
  input: Readonly<OrderCreateDto>,
): OrderIdempotencyIdentity {
  if (
    !Number.isSafeInteger(userId) ||
    userId < 1 ||
    userId > 2_147_483_647
  ) {
    return invalid(
      'userId',
      'Mã khách hàng xác thực không hợp lệ.',
    );
  }

  const key = readOrderIdempotencyKey(
    rawKey,
  );

  const request = createOrderRequestIdentity(
    input,
  );

  const requestHash = hashIdempotencyRequest({
    quoteId: request.quoteId,

    confirmedTotalAmount:
      request.confirmedTotalAmount,

    confirmed: request.confirmed,

    note: request.note,
  });

  return {
    subjectKey: String(userId),

    scope:
      ORDER_PLACEMENT_IDEMPOTENCY_SCOPE,

    key,

    requestHash,

    request,
  };
}
