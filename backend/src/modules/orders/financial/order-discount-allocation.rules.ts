import { ConflictException } from '@nestjs/common';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../common/validators/positive-int32-id';

import {
  MAX_VND_AMOUNT,
} from '../../vouchers/voucher.rules';

import type {
  OrderFinancialInput,
  OrderFinancialInputLine,
  OrderFinancialLine,
  OrderFinancialResult,
} from './order-financial.types';

function invalid(field: string): never {
  throw new ConflictException(
    apiErrorPayload(
      ErrorCode.CONFLICT,
      'Dữ liệu tài chính báo giá không hợp lệ. Vui lòng tạo báo giá mới.',
      [
        {
          field,
          message: 'Dữ liệu tài chính đơn hàng không hợp lệ.',
        },
      ],
    ),
  );
}

function money(
  value: number,
  field: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_VND_AMOUNT
  ) {
    return invalid(field);
  }

  return value;
}

function sumMoney(
  values: ReadonlyArray<number>,
  field: string,
): number {
  return values.reduce(
    (sum, value) => money(
      sum + money(value, field),
      field,
    ),
    0,
  );
}

interface AllocationRow {
  variantId: string;
  weight: number;
}

/**
 * Allocate an integer VND discount proportionally.
 *
 * BigInt prevents precision loss when multiplying
 * two large monetary amounts.
 *
 * Remaining VND units are distributed by largest
 * remainder, then ascending numeric variant ID.
 */
function allocate(
  rows: ReadonlyArray<AllocationRow>,
  discount: number,
): Map<string, number> {
  const result = new Map(
    rows.map((row) => [row.variantId, 0]),
  );

  const weightTotal = sumMoney(
    rows.map((row) => row.weight),
    'promotion.allocationBase',
  );

  money(discount, 'promotion.promotionDiscount');

  if (discount === 0) {
    return result;
  }

  if (
    weightTotal === 0 ||
    discount > weightTotal
  ) {
    return invalid('promotion.promotionDiscount');
  }

  const denominator = BigInt(weightTotal);

  const shares = rows
    .filter((row) => row.weight > 0)
    .map((row) => {
      const numerator =
        BigInt(discount) * BigInt(row.weight);

      return {
        ...row,
        amount: Number(numerator / denominator),
        remainder: numerator % denominator,
      };
    });

  const allocated = sumMoney(
    shares.map((share) => share.amount),
    'promotion.allocatedDiscount',
  );

  const remaining = discount - allocated;

  if (
    remaining < 0 ||
    remaining > shares.length
  ) {
    return invalid('promotion.allocatedDiscount');
  }

  shares.sort((left, right) => {
    if (left.remainder !== right.remainder) {
      return left.remainder > right.remainder
        ? -1
        : 1;
    }

    return (
      Number(left.variantId) -
      Number(right.variantId)
    );
  });

  for (const [index, share] of shares.entries()) {
    const amount =
      share.amount + (index < remaining ? 1 : 0);

    if (amount > share.weight) {
      return invalid('promotion.allocatedDiscount');
    }

    result.set(share.variantId, amount);
  }

  return result;
}

function validateLine(
  item: OrderFinancialInputLine,
  seen: Set<string>,
): void {
  if (
    typeof item.variantId !== 'string' ||
    !POSITIVE_INT32_ID_PATTERN.test(item.variantId) ||
    !Number.isSafeInteger(Number(item.variantId)) ||
    Number(item.variantId) > 2_147_483_647 ||
    seen.has(item.variantId)
  ) {
    return invalid('items.variantId');
  }

  seen.add(item.variantId);

  if (
    !Number.isSafeInteger(item.quantity) ||
    item.quantity < 1 ||
    item.quantity > 2_147_483_647
  ) {
    return invalid('items.quantity');
  }

  money(item.originalUnitPrice, 'items.originalUnitPrice');
  money(item.unitPrice, 'items.unitPrice');

  if (
    item.originalUnitPrice === 0 ||
    item.unitPrice > item.originalUnitPrice
  ) {
    return invalid('items.unitPrice');
  }

  if (
    !Number.isFinite(item.discountPercent) ||
    item.discountPercent < 0 ||
    item.discountPercent > 100
  ) {
    return invalid('items.discountPercent');
  }

  const expectedPrice = Math.round(
    (
      item.originalUnitPrice *
      (100 - item.discountPercent)
    ) / 100,
  );

  if (item.unitPrice !== expectedPrice) {
    return invalid('items.unitPrice');
  }

  const gross = money(
    item.originalUnitPrice * item.quantity,
    'items.lineTotal',
  );

  const merchandise = money(
    item.unitPrice * item.quantity,
    'items.lineTotal',
  );

  if (
    merchandise > gross ||
    item.lineTotal !== merchandise
  ) {
    return invalid('items.lineTotal');
  }
}

/**
 * Convert an already validated checkout snapshot
 * into the amounts required for Order persistence.
 *
 * This function does not calculate promotion
 * eligibility and performs no database writes.
 */
export function buildOrderFinancials(
  input: Readonly<OrderFinancialInput>,
): OrderFinancialResult {
  if (
    !Array.isArray(input.items) ||
    input.items.length === 0
  ) {
    return invalid('items');
  }

  const {
    promotionType,
    promotionDiscount,
    productDiscountAmount,
    requiresVerification,
  } = input.promotion;

  if (requiresVerification !== false) {
    return invalid('promotion.requiresVerification');
  }

  if (
    promotionType !== 'NONE' &&
    promotionType !== 'VOUCHER' &&
    promotionType !== 'MEMBER' &&
    promotionType !== 'BIRTHDAY'
  ) {
    return invalid('promotion.promotionType');
  }

  money(promotionDiscount, 'promotion.promotionDiscount');
  money(productDiscountAmount, 'promotion.productDiscountAmount');

  if (
    promotionType === 'NONE' &&
    promotionDiscount !== 0
  ) {
    return invalid('promotion.promotionDiscount');
  }

  const seen = new Set<string>();

  for (const item of input.items) {
    validateLine(item, seen);
  }

  const subtotal = sumMoney(
    input.items.map(
      (item) => item.originalUnitPrice * item.quantity,
    ),
    'subtotal',
  );

  const merchandiseSubtotal = sumMoney(
    input.items.map((item) => item.lineTotal),
    'merchandiseSubtotal',
  );

  if (
    input.subtotal !== subtotal ||
    input.merchandiseSubtotal !== merchandiseSubtotal ||
    productDiscountAmount !== subtotal - merchandiseSubtotal
  ) {
    return invalid('subtotal');
  }

  if (promotionDiscount > merchandiseSubtotal) {
    return invalid('promotion.promotionDiscount');
  }

  const memberPromotion =
    promotionType === 'MEMBER' ||
    promotionType === 'BIRTHDAY';

  const allocations = allocate(
    input.items.map((item) => ({
      variantId: item.variantId,

      weight:
        promotionType === 'NONE'
          ? 0
          : memberPromotion &&
              (
                item.discountPercent !== 0 ||
                item.unitPrice !== item.originalUnitPrice
              )
            ? 0
            : item.lineTotal,
    })),
    promotionDiscount,
  );

  const items: OrderFinancialLine[] =
    input.items.map((item) => {
      const gross =
        item.originalUnitPrice * item.quantity;

      const productDiscount =
        gross - item.lineTotal;

      const allocated =
        allocations.get(item.variantId) ?? 0;

      const discountAmount = money(
        productDiscount + allocated,
        'items.discountAmount',
      );

      return {
        variantId: item.variantId,
        quantity: item.quantity,

        unitPrice: item.originalUnitPrice,
        lineTotal: gross,

        productDiscountAmount: productDiscount,
        promotionDiscountAmount: allocated,

        discountAmount,
        netAmount: money(
          gross - discountAmount,
          'items.netAmount',
        ),
      };
    });

  const discountAmount = sumMoney(
    items.map((item) => item.discountAmount),
    'discountAmount',
  );

  const merchandiseNetAmount = sumMoney(
    items.map((item) => item.netAmount),
    'merchandiseNetAmount',
  );

  const shippingFee = money(
    input.shippingFee,
    'shippingFee',
  );

  const totalAmount = money(
    merchandiseNetAmount + shippingFee,
    'totalAmount',
  );

  if (
    discountAmount !==
      productDiscountAmount + promotionDiscount ||
    discountAmount !== input.discountAmount ||
    merchandiseNetAmount !== subtotal - discountAmount ||
    totalAmount !== input.totalAmount
  ) {
    return invalid('totalAmount');
  }

  return {
    items,

    subtotal,
    merchandiseSubtotal,

    productDiscountAmount,
    promotionDiscountAmount: promotionDiscount,
    discountAmount,

    merchandiseNetAmount,
    shippingFee,
    totalAmount,
  };
}
