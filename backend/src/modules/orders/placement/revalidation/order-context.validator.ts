import { ConflictException } from '@nestjs/common';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../../common/errors/api-error';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../../common/validators/positive-int32-id';

import type {
  OrderCheckoutSource,
  OrderSnapshotItem,
} from '../snapshot/order-snapshot.types';

export interface OrderContextLine {
  id: string;
  variantId: string;
  quantity: number;
}

function conflict(field: string): never {
  throw new ConflictException(
    apiErrorPayload(
      ErrorCode.CONFLICT,
      'Dữ liệu phiên thanh toán và báo giá không khớp.',
      [
        {
          field,
          message: 'Thông tin phiên thanh toán không khớp với báo giá.',
        },
      ],
    ),
  );
}

export function readOrderContextLines(
  value: unknown,
): OrderContextLine[] {
  if (
    !Array.isArray(value) ||
    value.length === 0
  ) {
    return conflict('context.items');
  }

  const rows: unknown[] = value;

  const seenIds = new Set<string>();

  const seenVariants = new Set<string>();

  return rows.map((row, index) => {
    const field = `context.items.${index}`;

    if (
      row === null ||
      typeof row !== 'object' ||
      Array.isArray(row)
    ) {
      return conflict(field);
    }

    const item = row as Record<string, unknown>;

    const {
      id,
      variantId,
      quantity,
    } = item;

    if (
      typeof id !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(id)
    ) {
      return conflict(`${field}.id`);
    }

    if (
      typeof variantId !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(variantId)
    ) {
      return conflict(`${field}.variantId`);
    }

    if (
      typeof quantity !== 'number' ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 2_147_483_647
    ) {
      return conflict(`${field}.quantity`);
    }

    if (seenIds.has(id)) {
      return conflict(`${field}.id`);
    }

    if (seenVariants.has(variantId)) {
      return conflict(`${field}.variantId`);
    }

    if (item.selected !== true) {
      return conflict(`${field}.selected`);
    }

    if (item.eligible !== true) {
      return conflict(`${field}.eligible`);
    }

    seenIds.add(id);
    seenVariants.add(variantId);

    return {
      id,
      variantId,
      quantity,
    };
  });
}

export function assertOrderContextMatches(
  source: OrderCheckoutSource,
  contextItems: unknown,
  quoteItems: ReadonlyArray<OrderSnapshotItem>,
): void {
  if (
    source !== 'CART' &&
    source !== 'BUY_NOW'
  ) {
    return conflict('context.source');
  }

  const lines = readOrderContextLines(
    contextItems,
  );

  if (
    quoteItems.length === 0 ||
    lines.length !== quoteItems.length
  ) {
    return conflict('itemsSnapshot');
  }

  if (
    source === 'BUY_NOW' &&
    (
      lines.length !== 1 ||
      lines[0].id !== lines[0].variantId
    )
  ) {
    return conflict('context.items');
  }

  const quoteMap = new Map(
    quoteItems.map((item) => [
      item.variantId,
      item,
    ]),
  );

  if (quoteMap.size !== quoteItems.length) {
    return conflict(
      'itemsSnapshot.variantId',
    );
  }

  const quoteIds = new Set(
    quoteItems.map((item) => item.id),
  );

  if (quoteIds.size !== quoteItems.length) {
    return conflict('itemsSnapshot.id');
  }

  for (const line of lines) {
    const item = quoteMap.get(
      line.variantId,
    );

    if (!item) {
      return conflict(
        'itemsSnapshot.variantId',
      );
    }

    if (item.id !== line.id) {
      return conflict(
        'itemsSnapshot.id',
      );
    }

    if (item.quantity !== line.quantity) {
      return conflict(
        'itemsSnapshot.quantity',
      );
    }
  }

  // Context prices are historical.
  // Current prices are checked separately
  // during order quote revalidation.
}
