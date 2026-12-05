import { readOrderShippingAddress } from '../../shipping/order-shipping-address.rules';

import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  PaymentMethod,
  Prisma,
  PromotionType,
} from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../../common/errors/api-error';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../../common/validators/positive-int32-id';

import {
  MAX_VND_AMOUNT,
  VOUCHER_CODE_PATTERN,
} from '../../../vouchers/voucher.rules';

import {
  calculateQuoteTotals,
} from '../../checkout/checkout-quote.service';

import type {
  OrderCheckoutSource,
  OrderMembershipTier,
  OrderPromotionSnapshot,
  OrderSnapshotInput,
  OrderSnapshotItem,
  ValidatedOrderSnapshot,
} from './order-snapshot.types';

function conflict(field: string): never {
  throw new ConflictException(
    apiErrorPayload(
      ErrorCode.CONFLICT,
      'Dữ liệu báo giá không hợp lệ. Vui lòng tạo báo giá mới.',
      [
        {
          field,
          message: 'Dữ liệu báo giá đã lưu không hợp lệ.',
        },
      ],
    ),
  );
}

function readObject(
  value: unknown,
  field: string,
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return conflict(field);
  }

  return value as Record<string, unknown>;
}

function readText(
  value: unknown,
  field: string,
  maxLength: number,
): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    Array.from(value).length > maxLength
  ) {
    return conflict(field);
  }

  return value;
}

function readId(
  value: unknown,
  field: string,
): string {
  if (
    typeof value !== 'string' ||
    !POSITIVE_INT32_ID_PATTERN.test(value)
  ) {
    return conflict(field);
  }

  return value;
}

function readInteger(
  value: unknown,
  field: string,
  min = 0,
  max = MAX_VND_AMOUNT,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    return conflict(field);
  }

  return value;
}

function readPositiveInt(
  value: unknown,
  field: string,
): number {
  return readInteger(
    value,
    field,
    1,
    2_147_483_647,
  );
}

function readPercent(
  value: unknown,
  field: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  ) {
    return conflict(field);
  }

  return value;
}

function readSource(
  value: unknown,
): OrderCheckoutSource {
  if (
    value !== 'CART' &&
    value !== 'BUY_NOW'
  ) {
    return conflict('source');
  }

  return value;
}

function readTier(
  value: unknown,
): OrderMembershipTier {
  switch (value) {
    case 'UNRANKED':
    case 'LOYAL':
    case 'VIP':
    case 'SUPER_VIP':
      return value;

    default:
      return conflict(
        'promotionSnapshot.membershipTier',
      );
  }
}

function rejectFields(
  snapshot: Record<string, unknown>,
  fields: readonly string[],
): void {
  for (const field of fields) {
    if (
      Object.prototype.hasOwnProperty.call(
        snapshot,
        field,
      )
    ) {
      conflict(
        `promotionSnapshot.${field}`,
      );
    }
  }
}

export function readOrderSnapshotItems(
  value: unknown,
): OrderSnapshotItem[] {
  if (
    !Array.isArray(value) ||
    value.length === 0
  ) {
    return conflict('itemsSnapshot');
  }

  const seenVariants = new Set<string>();
  const seenIds = new Set<string>();

  const rows: unknown[] = value;

  return rows.map((row, index) => {
    const path = `itemsSnapshot.${index}`;

    const item = readObject(row, path);

    const id = readId(
      item.id,
      `${path}.id`,
    );

    const variantId = readId(
      item.variantId,
      `${path}.variantId`,
    );

    if (
      seenVariants.has(variantId) ||
      seenIds.has(id)
    ) {
      return conflict(`${path}.variantId`);
    }

    seenVariants.add(variantId);
    seenIds.add(id);

    const color = readObject(
      item.color,
      `${path}.color`,
    );

    const size = readObject(
      item.size,
      `${path}.size`,
    );

    const quantity = readPositiveInt(
      item.quantity,
      `${path}.quantity`,
    );

    const originalUnitPrice = readInteger(
      item.originalUnitPrice,
      `${path}.originalUnitPrice`,
      1,
    );

    const unitPrice = readInteger(
      item.unitPrice,
      `${path}.unitPrice`,
    );

    const discountPercent = readPercent(
      item.discountPercent,
      `${path}.discountPercent`,
    );

    const expectedUnitPrice = Math.round(
      (
        originalUnitPrice *
        (100 - discountPercent)
      ) / 100,
    );

    if (
      unitPrice > originalUnitPrice ||
      unitPrice !== expectedUnitPrice
    ) {
      return conflict(`${path}.unitPrice`);
    }

    const lineTotal = readInteger(
      item.lineTotal,
      `${path}.lineTotal`,
    );

    if (lineTotal !== unitPrice * quantity) {
      return conflict(`${path}.lineTotal`);
    }

    if (
      item.selected !== true ||
      item.eligible !== true
    ) {
      return conflict(`${path}.eligible`);
    }

    return {
      id,
      variantId,

      productId: readId(
        item.productId,
        `${path}.productId`,
      ),

      productName: readText(
        item.productName,
        `${path}.productName`,
        255,
      ),

      sku: readText(
        item.sku,
        `${path}.sku`,
        80,
      ),

      colorName: readText(
        color.name,
        `${path}.color.name`,
        60,
      ),

      sizeCode: readText(
        size.code,
        `${path}.size.code`,
        10,
      ),

      quantity,
      originalUnitPrice,
      discountPercent,
      unitPrice,
      lineTotal,
    };
  });
}

export function readOrderPromotionSnapshot(
  value: unknown,
): OrderPromotionSnapshot {
  const snapshot = readObject(
    value,
    'promotionSnapshot',
  );

  if (snapshot.snapshotVersion !== 1) {
    return conflict(
      'promotionSnapshot.snapshotVersion',
    );
  }

  const source = readSource(snapshot.source);

  if (
    typeof snapshot.requiresVerification !== 'boolean'
  ) {
    return conflict(
      'promotionSnapshot.requiresVerification',
    );
  }

  if (snapshot.requiresVerification) {
    throw new UnprocessableEntityException(
      apiErrorPayload(
        ErrorCode.BUSINESS_RULE_VIOLATION,
        'Ưu đãi đang chờ xác minh.',
      ),
    );
  }

  const promotionType = snapshot.promotionType;

  if (
    promotionType !== PromotionType.NONE &&
    promotionType !== PromotionType.VOUCHER &&
    promotionType !== PromotionType.MEMBER &&
    promotionType !== PromotionType.BIRTHDAY
  ) {
    return conflict(
      'promotionSnapshot.promotionType',
    );
  }

  const paymentMethod = snapshot.paymentMethod;

  if (
    paymentMethod !== PaymentMethod.COD &&
    paymentMethod !== PaymentMethod.MOMO
  ) {
    return conflict(
      'promotionSnapshot.paymentMethod',
    );
  }

  const address = readOrderShippingAddress(
    snapshot.address,
  );

  const promotionPercent = readPercent(
    snapshot.promotionPercent,
    'promotionSnapshot.promotionPercent',
  );

  const promotionDiscount = readInteger(
    snapshot.promotionDiscount,
    'promotionSnapshot.promotionDiscount',
  );

  const result: OrderPromotionSnapshot = {
    snapshotVersion: 1,
    source,
    promotionType,
    promotionPercent,
    promotionDiscount,

    productDiscountAmount: readInteger(
      snapshot.productDiscountAmount,
      'promotionSnapshot.productDiscountAmount',
    ),

    merchandiseSubtotal: readInteger(
      snapshot.merchandiseSubtotal,
      'promotionSnapshot.merchandiseSubtotal',
    ),

    requiresVerification: false,

    voucherCode: null,

    paymentMethod,

    address,
  };

  const voucherFields = [
    'voucherId',
    'voucherVersion',
  ];

  const membershipFields = [
    'membershipTier',
    'membershipPolicyVersion',
    'memberProfileId',
    'birthdayYear',
  ];

  if (promotionType === PromotionType.VOUCHER) {
    rejectFields(snapshot, membershipFields);

    const code = readText(
      snapshot.voucherCode,
      'promotionSnapshot.voucherCode',
      40,
    );

    if (!VOUCHER_CODE_PATTERN.test(code)) {
      return conflict(
        'promotionSnapshot.voucherCode',
      );
    }

    result.voucherCode = code;

    result.voucherId = readPositiveInt(
      snapshot.voucherId,
      'promotionSnapshot.voucherId',
    );

    result.voucherVersion = readPositiveInt(
      snapshot.voucherVersion,
      'promotionSnapshot.voucherVersion',
    );

    if (promotionPercent <= 0) {
      return conflict(
        'promotionSnapshot.promotionPercent',
      );
    }

    return result;
  }

  if (snapshot.voucherCode !== null) {
    return conflict(
      'promotionSnapshot.voucherCode',
    );
  }

  rejectFields(snapshot, voucherFields);

  if (promotionType === PromotionType.NONE) {
    rejectFields(snapshot, membershipFields);

    if (
      promotionPercent !== 0 ||
      promotionDiscount !== 0
    ) {
      return conflict(
        'promotionSnapshot.promotionDiscount',
      );
    }

    return result;
  }

  if (promotionPercent <= 0) {
    return conflict(
      'promotionSnapshot.promotionPercent',
    );
  }

  result.membershipTier = readTier(
    snapshot.membershipTier,
  );

  result.membershipPolicyVersion =
    readPositiveInt(
      snapshot.membershipPolicyVersion,
      'promotionSnapshot.membershipPolicyVersion',
    );

  result.memberProfileId = readPositiveInt(
    snapshot.memberProfileId,
    'promotionSnapshot.memberProfileId',
  );

  if (promotionType === PromotionType.BIRTHDAY) {
    result.birthdayYear = readPositiveInt(
      snapshot.birthdayYear,
      'promotionSnapshot.birthdayYear',
    );
  } else {
    rejectFields(
      snapshot,
      ['birthdayYear'],
    );
  }

  return result;
}

export function validateOrderSnapshot(
  input: OrderSnapshotInput,
): ValidatedOrderSnapshot {
  const items = readOrderSnapshotItems(
    input.itemsSnapshot,
  );

  const promotion = readOrderPromotionSnapshot(
    input.promotionSnapshot,
  );

  const source = readSource(input.source);

  if (source !== promotion.source) {
    return conflict(
      'promotionSnapshot.source',
    );
  }

  if (
    source === 'BUY_NOW' &&
    (
      items.length !== 1 ||
      items[0].id !== items[0].variantId
    )
  ) {
    return conflict('itemsSnapshot');
  }

  let totals: ReturnType<
    typeof calculateQuoteTotals
  >;

  try {
    totals = calculateQuoteTotals(
      items,
      promotion.promotionDiscount,
    );
  } catch (error) {
    if (
      error instanceof UnprocessableEntityException
    ) {
      return conflict('totals');
    }

    throw error;
  }

  if (
    promotion.merchandiseSubtotal !==
      totals.merchandiseSubtotal ||
    promotion.productDiscountAmount !==
      totals.subtotal - totals.merchandiseSubtotal
  ) {
    return conflict('promotionSnapshot');
  }

  if (
    promotion.promotionType === PromotionType.VOUCHER
  ) {
    const maximumDiscount = new Prisma.Decimal(
      totals.merchandiseSubtotal,
    )
      .mul(promotion.promotionPercent)
      .div(100)
      .toDecimalPlaces(
        0,
        Prisma.Decimal.ROUND_HALF_UP,
      )
      .toNumber();

    if (
      promotion.promotionDiscount >
      maximumDiscount
    ) {
      return conflict(
        'promotionSnapshot.promotionDiscount',
      );
    }
  }

  if (
    promotion.promotionType === PromotionType.MEMBER ||
    promotion.promotionType === PromotionType.BIRTHDAY
  ) {
    const fullPriceSubtotal = items.reduce(
      (sum, item) => {
        if (
          item.discountPercent !== 0 ||
          item.originalUnitPrice !== item.unitPrice
        ) {
          return sum;
        }

        return sum + item.lineTotal;
      },
      0,
    );

    if (fullPriceSubtotal <= 0) {
      return conflict(
        'promotionSnapshot.promotionDiscount',
      );
    }

    const expectedDiscount = new Prisma.Decimal(
      fullPriceSubtotal,
    )
      .mul(promotion.promotionPercent)
      .div(100)
      .toDecimalPlaces(
        0,
        Prisma.Decimal.ROUND_HALF_UP,
      )
      .toNumber();

    if (
      promotion.promotionDiscount !==
      expectedDiscount
    ) {
      return conflict(
        'promotionSnapshot.promotionDiscount',
      );
    }
  }

  const fields = [
    'subtotal',
    'discountAmount',
    'shippingFee',
    'totalAmount',
  ] as const;

  for (const field of fields) {
    readInteger(input[field], field);

    if (input[field] !== totals[field]) {
      return conflict(field);
    }
  }

  return {
    items,
    promotion,
    ...totals,
  };
}
