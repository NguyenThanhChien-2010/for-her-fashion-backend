import { InternalServerErrorException } from '@nestjs/common';

import {
  Prisma,
  PromotionType,
} from '@prisma/client';

import type {
  ValidatedOrderPlacement,
} from '../placement/order-placement-validation.service';

import type {
  OrderIdempotencyIdentity,
} from '../placement/idempotency/order-idempotency.identity';

import {
  ORDER_PLACEMENT_IDEMPOTENCY_SCOPE,
} from '../placement/order-placement.constants';

import {
  toOrderShippingColumns,
} from '../shipping/order-shipping-address.rules';

import {
  generateOrderCode,
} from './order-code.rules';

import {
  buildOrderInitialState,
} from './order-initial-state.rules';

export type OrderPersistencePlacement = Pick<
  ValidatedOrderPlacement,
  'userId' | 'quoteId' | 'snapshot' | 'financial'
>;

export interface OrderPersistenceInput {
  readonly placement: Readonly<OrderPersistencePlacement>;
  readonly identity: Readonly<OrderIdempotencyIdentity>;
  readonly createdAt: Date;
}

function invalidPersistenceData(): never {
  throw new InternalServerErrorException(
    'Inconsistent validated order persistence data.',
  );
}

export function buildOrderPersistenceData(
  input: Readonly<OrderPersistenceInput>,
): Prisma.OrderUncheckedCreateInput {
  const {
    placement,
    identity,
    createdAt,
  } = input;

  const {
    snapshot,
    financial,
  } = placement;

  const promotion = snapshot.promotion;

  // Verify the validated data belongs to the same
  // authenticated and confirmed request.
  if (
    identity.subjectKey !== String(placement.userId) ||
    identity.scope !== ORDER_PLACEMENT_IDEMPOTENCY_SCOPE ||
    identity.request.quoteId !== String(placement.quoteId) ||
    identity.request.confirmed !== true ||
    identity.request.confirmedTotalAmount !== financial.totalAmount
  ) {
    return invalidPersistenceData();
  }

  if (
    promotion.requiresVerification !== false ||
    financial.subtotal !== snapshot.subtotal ||
    financial.merchandiseSubtotal !== snapshot.merchandiseSubtotal ||
    financial.discountAmount !== snapshot.discountAmount ||
    financial.shippingFee !== snapshot.shippingFee ||
    financial.totalAmount !== snapshot.totalAmount ||
    financial.productDiscountAmount !== promotion.productDiscountAmount ||
    financial.promotionDiscountAmount !== promotion.promotionDiscount
  ) {
    return invalidPersistenceData();
  }

  const snapshotByVariant = new Map(
    snapshot.items.map((item) => [
      item.variantId,
      item,
    ]),
  );

  const financialByVariant = new Map(
    financial.items.map((item) => [
      item.variantId,
      item,
    ]),
  );

  if (
    snapshot.items.length === 0 ||
    snapshotByVariant.size !== snapshot.items.length ||
    financialByVariant.size !== financial.items.length ||
    snapshot.items.length !== financial.items.length
  ) {
    return invalidPersistenceData();
  }

  // Preserve snapshot order, but match financial
  // lines by variant ID rather than array index.
  const items: Prisma.OrderItemUncheckedCreateWithoutOrderInput[] =
    snapshot.items.map((item) => {
      const line = financialByVariant.get(
        item.variantId,
      );

      if (
        !line ||
        line.quantity !== item.quantity ||
        line.unitPrice !== item.originalUnitPrice ||
        line.lineTotal !== item.originalUnitPrice * item.quantity ||
        line.discountAmount !==
          line.productDiscountAmount + line.promotionDiscountAmount ||
        line.netAmount !== line.lineTotal - line.discountAmount
      ) {
        return invalidPersistenceData();
      }

      return {
        variantId: Number(item.variantId),

        productName: item.productName,
        sku: item.sku,
        colorName: item.colorName,
        sizeCode: item.sizeCode,

        quantity: line.quantity,

        unitPrice: new Prisma.Decimal(
          line.unitPrice,
        ),

        lineTotal: new Prisma.Decimal(
          line.lineTotal,
        ),

        discountAmount: new Prisma.Decimal(
          line.discountAmount,
        ),

        netAmount: new Prisma.Decimal(
          line.netAmount,
        ),
      };
    });

  const sums = financial.items.reduce(
    (total, line) => ({
      gross: total.gross + line.lineTotal,
      productDiscount:
        total.productDiscount + line.productDiscountAmount,
      promotionDiscount:
        total.promotionDiscount + line.promotionDiscountAmount,
      discount: total.discount + line.discountAmount,
      net: total.net + line.netAmount,
    }),
    {
      gross: 0,
      productDiscount: 0,
      promotionDiscount: 0,
      discount: 0,
      net: 0,
    },
  );

  if (
    sums.gross !== financial.subtotal ||
    sums.productDiscount !== financial.productDiscountAmount ||
    sums.promotionDiscount !== financial.promotionDiscountAmount ||
    sums.discount !== financial.discountAmount ||
    sums.net !== financial.merchandiseNetAmount ||
    sums.gross - sums.discount !== sums.net ||
    sums.net + financial.shippingFee !== financial.totalAmount
  ) {
    return invalidPersistenceData();
  }

  const isVoucher =
    promotion.promotionType === PromotionType.VOUCHER;

  const isMembership =
    promotion.promotionType === PromotionType.MEMBER ||
    promotion.promotionType === PromotionType.BIRTHDAY;

  if (
    isVoucher &&
    (
      promotion.voucherId == null ||
      promotion.voucherCode == null
    )
  ) {
    return invalidPersistenceData();
  }

  if (
    isMembership &&
    (
      promotion.membershipTier == null ||
      promotion.membershipPolicyVersion == null
    )
  ) {
    return invalidPersistenceData();
  }

  const initialState = buildOrderInitialState(
    promotion.paymentMethod,
    createdAt,
  );

  return {
    code: generateOrderCode(createdAt),

    userId: placement.userId,
    checkoutQuoteId: placement.quoteId,
    idempotencyKey: identity.key,

    ...initialState,

    subtotal: new Prisma.Decimal(
      financial.subtotal,
    ),

    shippingFee: new Prisma.Decimal(
      financial.shippingFee,
    ),

    discountAmount: new Prisma.Decimal(
      financial.discountAmount,
    ),

    total: new Prisma.Decimal(
      financial.totalAmount,
    ),

    promotionType: promotion.promotionType,

    promotionPercent: new Prisma.Decimal(
      promotion.promotionPercent,
    ),

    voucherId: isVoucher
      ? promotion.voucherId
      : null,

    voucherCode: isVoucher
      ? promotion.voucherCode
      : null,

    membershipTierName: isMembership
      ? promotion.membershipTier
      : null,

    membershipPolicyVersion: isMembership
      ? promotion.membershipPolicyVersion
      : null,

    ...toOrderShippingColumns(
      promotion.address,
    ),

    // Preserve the exact note used in the request hash.
    note: identity.request.note,

    createdAt: new Date(createdAt.getTime()),

    items: {
      create: items,
    },
  };
}
