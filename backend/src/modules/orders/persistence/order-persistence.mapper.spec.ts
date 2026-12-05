import {
  InternalServerErrorException,
} from '@nestjs/common';

import {
  PaymentMethod,
  Prisma,
  PromotionType,
} from '@prisma/client';

import {
  buildOrderFinancials,
} from '../financial/order-discount-allocation.rules';

import {
  buildOrderIdempotencyIdentity,
} from '../placement/idempotency/order-idempotency.identity';

import type {
  OrderPromotionSnapshot,
  OrderSnapshotItem,
  ValidatedOrderSnapshot,
} from '../placement/snapshot/order-snapshot.types';

import {
  buildOrderPersistenceData,
} from './order-persistence.mapper';

import type {
  OrderPersistenceInput,
} from './order-persistence.mapper';

describe('M06 Order Persistence Mapper', () => {
  const userId = 1;
  const quoteId = 123;
  const key = 'persistence-key-0001';

  function makeInput(
    method: PaymentMethod = PaymentMethod.COD,
    promotionType: PromotionType = PromotionType.NONE,
    note?: string,
  ): OrderPersistenceInput {
    const items: OrderSnapshotItem[] = [
      {
        id: '10',
        variantId: '101',
        productId: '1',
        productName: 'Product A',
        sku: 'SKU-101',
        colorName: 'Red',
        sizeCode: 'M',
        quantity: 2,
        originalUnitPrice: 350000,
        discountPercent: 0,
        unitPrice: 350000,
        lineTotal: 700000,
      },
      {
        id: '11',
        variantId: '102',
        productId: '2',
        productName: 'Product B',
        sku: 'SKU-102',
        colorName: 'Blue',
        sizeCode: 'L',
        quantity: 1,
        originalUnitPrice: 300000,
        discountPercent: 10,
        unitPrice: 270000,
        lineTotal: 270000,
      },
    ];

    const promotion: OrderPromotionSnapshot = {
      snapshotVersion: 1,
      source: 'CART',
      promotionType,
      promotionPercent: 0,
      promotionDiscount: 0,
      productDiscountAmount: 30000,
      merchandiseSubtotal: 970000,
      requiresVerification: false,
      voucherCode: null,
      paymentMethod: method,
      address: {
        recipientName: 'Local Customer',
        phone: '0901234567',
        email: 'customer@example.test',
        addressLine: '12 Test Street',
        province: 'TP.HCM',
        ward: 'Test Ward',
        district: null,
        postalCode: '700000',
      },
    };

    if (promotionType === PromotionType.VOUCHER) {
      promotion.promotionPercent = 10;
      promotion.promotionDiscount = 97000;
      promotion.voucherCode = 'FORHER10';
      promotion.voucherId = 1;
      promotion.voucherVersion = 2;
    }

    if (promotionType === PromotionType.MEMBER) {
      promotion.promotionPercent = 10;
      promotion.promotionDiscount = 70000;
      promotion.membershipTier = 'VIP';
      promotion.membershipPolicyVersion = 3;
      promotion.memberProfileId = 4;
    }

    if (promotionType === PromotionType.BIRTHDAY) {
      promotion.promotionPercent = 15;
      promotion.promotionDiscount = 105000;
      promotion.membershipTier = 'VIP';
      promotion.membershipPolicyVersion = 3;
      promotion.memberProfileId = 4;
      promotion.birthdayYear = 2026;
    }

    const snapshot: ValidatedOrderSnapshot = {
      items,
      promotion,
      subtotal: 1000000,
      merchandiseSubtotal: 970000,
      discountAmount:
        30000 + promotion.promotionDiscount,
      shippingFee: 30000,
      totalAmount:
        1000000 - promotion.promotionDiscount,
    };

    const financial = buildOrderFinancials(snapshot);

    const identity = buildOrderIdempotencyIdentity(
      userId,
      key,
      {
        quoteId: String(quoteId),
        confirmed: true,
        confirmedTotalAmount: financial.totalAmount,
        ...(note === undefined ? {} : { note }),
      },
    );

    return {
      placement: {
        userId,
        quoteId,
        snapshot,
        financial,
      },
      identity,
      createdAt: new Date(
        '2026-12-05T09:00:00.000Z',
      ),
    };
  }

  function getItems(
    data: Prisma.OrderUncheckedCreateInput,
  ): Prisma.OrderItemUncheckedCreateWithoutOrderInput[] {
    const rows = data.items?.create;

    if (!rows || !Array.isArray(rows)) {
      throw new Error(
        'Expected nested OrderItem array.',
      );
    }

    const result: Prisma.OrderItemUncheckedCreateWithoutOrderInput[] =
      [];

    for (const row of rows) {
      if (
        !('variantId' in row) ||
        typeof row.variantId !== 'number'
      ) {
        throw new Error(
          'Expected unchecked OrderItem with variantId.',
        );
      }

      result.push(row);
    }

    return result;
  }

  function requireDecimal(
    value: unknown,
  ): Prisma.Decimal {
    if (!(value instanceof Prisma.Decimal)) {
      throw new Error(
        'Expected an actual Prisma.Decimal value.',
      );
    }

    return value;
  }

  it('PM-01 maps COD identity and initial state', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data).toMatchObject({
      userId: 1,
      checkoutQuoteId: 123,
      idempotencyKey: key,
      status: 'AWAITING_CONFIRMATION',
      paymentMethod: 'COD',
      paymentStatus: 'UNPAID',
      deliveryStatus: 'NOT_SHIPPED',
      paymentExpiresAt: null,
      version: 1,
    });
  });

  it('PM-02 maps MOMO payment deadline', () => {
    const data = buildOrderPersistenceData(
      makeInput(PaymentMethod.MOMO),
    );

    expect(data).toMatchObject({
      status: 'AWAITING_PAYMENT',
      paymentMethod: 'MOMO',
      paymentStatus: 'UNPAID',
      deliveryStatus: 'NOT_SHIPPED',
      paymentExpiresAt: new Date(
        '2026-12-05T09:15:00.000Z',
      ),
    });
  });

  it('PM-03 generates the code using creation time', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data.code).toMatch(
      /^FH20261205[0-9A-F]{16}$/,
    );

    expect(data.createdAt).toEqual(
      new Date('2026-12-05T09:00:00.000Z'),
    );
  });

  it('PM-04 maps all shipping columns', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data).toMatchObject({
      shipName: 'Local Customer',
      shipPhone: '0901234567',
      shipEmail: 'customer@example.test',
      shipAddress: '12 Test Street',
      shipProvince: 'TP.HCM',
      shipWard: 'Test Ward',
      shipDistrict: null,
      shipPostalCode: '700000',
    });
  });

  it('PM-05 stores all order money as Prisma Decimal', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data.subtotal).toBeInstanceOf(
      Prisma.Decimal,
    );

    expect(data.shippingFee).toBeInstanceOf(
      Prisma.Decimal,
    );

    expect(data.discountAmount).toBeInstanceOf(
      Prisma.Decimal,
    );

    expect(data.total).toBeInstanceOf(
      Prisma.Decimal,
    );
  });

  it('PM-06 maps the order totals without recalculating prices', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data.subtotal.toString()).toBe(
      '1000000',
    );

    expect(data.shippingFee?.toString()).toBe(
      '30000',
    );

    expect(data.discountAmount?.toString()).toBe(
      '30000',
    );

    expect(data.total.toString()).toBe(
      '1000000',
    );
  });

  it('PM-07 maps nested product snapshots', () => {
    const rows = getItems(
      buildOrderPersistenceData(makeInput()),
    );

    expect(rows).toHaveLength(2);

    expect(rows[0]).toMatchObject({
      variantId: 101,
      productName: 'Product A',
      sku: 'SKU-101',
      colorName: 'Red',
      sizeCode: 'M',
      quantity: 2,
    });

    expect(rows[1]).toMatchObject({
      variantId: 102,
      productName: 'Product B',
      sku: 'SKU-102',
      colorName: 'Blue',
      sizeCode: 'L',
      quantity: 1,
    });
  });

  it('PM-08 preserves original unit price on a discounted item', () => {
    const rows = getItems(
      buildOrderPersistenceData(makeInput()),
    );

    expect(rows[1].unitPrice.toString()).toBe(
      '300000',
    );

    expect(rows[1].lineTotal.toString()).toBe(
      '300000',
    );

    expect(rows[1].discountAmount?.toString()).toBe(
      '30000',
    );

    expect(rows[1].netAmount.toString()).toBe(
      '270000',
    );
  });

  it('PM-09 maps NONE without promotion references', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data).toMatchObject({
      promotionType: 'NONE',
      voucherId: null,
      voucherCode: null,
      membershipTierName: null,
      membershipPolicyVersion: null,
    });

    expect(data.promotionPercent?.toString()).toBe(
      '0',
    );
  });

  it('PM-10 maps VOUCHER and combined discounts', () => {
    const data = buildOrderPersistenceData(
      makeInput(
        PaymentMethod.COD,
        PromotionType.VOUCHER,
      ),
    );

    expect(data).toMatchObject({
      promotionType: 'VOUCHER',
      voucherId: 1,
      voucherCode: 'FORHER10',
      membershipTierName: null,
      membershipPolicyVersion: null,
    });

    expect(data.promotionPercent?.toString()).toBe(
      '10',
    );

    expect(data.discountAmount?.toString()).toBe(
      '127000',
    );

    expect(data.total.toString()).toBe(
      '903000',
    );
  });

  it('PM-11 maps MEMBER tier and policy version', () => {
    const data = buildOrderPersistenceData(
      makeInput(
        PaymentMethod.COD,
        PromotionType.MEMBER,
      ),
    );

    expect(data).toMatchObject({
      promotionType: 'MEMBER',
      membershipTierName: 'VIP',
      membershipPolicyVersion: 3,
      voucherId: null,
      voucherCode: null,
    });

    expect(data.discountAmount?.toString()).toBe(
      '100000',
    );

    expect(data.total.toString()).toBe(
      '930000',
    );
  });

  it('PM-12 maps a validated BIRTHDAY snapshot', () => {
    const data = buildOrderPersistenceData(
      makeInput(
        PaymentMethod.COD,
        PromotionType.BIRTHDAY,
      ),
    );

    expect(data).toMatchObject({
      promotionType: 'BIRTHDAY',
      membershipTierName: 'VIP',
      membershipPolicyVersion: 3,
      voucherId: null,
      voucherCode: null,
    });

    expect(data.discountAmount?.toString()).toBe(
      '135000',
    );

    expect(data.total.toString()).toBe(
      '895000',
    );
  });

  it('PM-13 preserves the exact hashed note', () => {
    const note = '  Local test order  ';

    const data = buildOrderPersistenceData(
      makeInput(
        PaymentMethod.COD,
        PromotionType.NONE,
        note,
      ),
    );

    expect(data.note).toBe(note);
  });

  it('PM-14 maps an omitted note to null', () => {
    const data = buildOrderPersistenceData(
      makeInput(),
    );

    expect(data.note).toBeNull();
  });

  it('PM-15 preserves an explicit empty note', () => {
    const data = buildOrderPersistenceData(
      makeInput(
        PaymentMethod.COD,
        PromotionType.NONE,
        '',
      ),
    );

    expect(data.note).toBe('');
  });

  it('PM-16 matches financial lines by variant rather than index', () => {
    const input = makeInput();

    input.placement.financial.items.reverse();

    const rows = getItems(
      buildOrderPersistenceData(input),
    );

    expect(rows[0].variantId).toBe(101);
    expect(rows[0].unitPrice.toString()).toBe(
      '350000',
    );

    expect(rows[1].variantId).toBe(102);
    expect(rows[1].unitPrice.toString()).toBe(
      '300000',
    );
  });

  it('PM-17 rejects mismatched customer identity', () => {
    const input = makeInput();

    expect(() =>
      buildOrderPersistenceData({
        ...input,
        placement: {
          ...input.placement,
          userId: 2,
        },
      }),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-18 rejects mismatched quote identity', () => {
    const input = makeInput();

    expect(() =>
      buildOrderPersistenceData({
        ...input,
        placement: {
          ...input.placement,
          quoteId: 456,
        },
      }),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-19 rejects a mismatched financial total', () => {
    const input = makeInput();

    input.placement.financial.totalAmount++;

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-20 rejects missing financial lines', () => {
    const input = makeInput();

    input.placement.financial.items.pop();

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-21 rejects duplicate financial variant IDs', () => {
    const input = makeInput();

    const lines = input.placement.financial.items;

    lines[1] = { ...lines[0] };

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-22 rejects duplicate snapshot variants', () => {
    const input = makeInput();

    const lines = input.placement.snapshot.items;

    lines[1] = { ...lines[0] };

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-23 rejects mismatched line quantity', () => {
    const input = makeInput();

    input.placement.financial.items[0].quantity++;

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-24 rejects inconsistent line net amount', () => {
    const input = makeInput();

    input.placement.financial.items[0].netAmount++;

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-25 rejects a pending verification snapshot', () => {
    const input = makeInput(
      PaymentMethod.COD,
      PromotionType.BIRTHDAY,
    );

    input.placement.snapshot.promotion.requiresVerification =
      true;

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-26 rejects missing voucher metadata', () => {
    const input = makeInput(
      PaymentMethod.COD,
      PromotionType.VOUCHER,
    );

    delete input.placement.snapshot.promotion.voucherId;

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-27 rejects missing membership policy metadata', () => {
    const input = makeInput(
      PaymentMethod.COD,
      PromotionType.MEMBER,
    );

    delete input.placement.snapshot.promotion.membershipPolicyVersion;

    expect(() =>
      buildOrderPersistenceData(input),
    ).toThrow(InternalServerErrorException);
  });

  it('PM-28 does not mutate validated input', () => {
    const input = makeInput(
      PaymentMethod.MOMO,
      PromotionType.VOUCHER,
    );

    const before = JSON.stringify(input);

    buildOrderPersistenceData(input);

    expect(JSON.stringify(input)).toBe(before);
  });

  it('PM-29 creates independent persistence values', () => {
    const input = makeInput();

    const first = buildOrderPersistenceData(input);

    const second = buildOrderPersistenceData(input);

    expect(first).not.toBe(second);
    expect(first.items).not.toBe(second.items);
    expect(first.createdAt).not.toBe(second.createdAt);
  });

  it('PM-30 reconciles all persisted line amounts with order totals', () => {
    const data = buildOrderPersistenceData(
      makeInput(
        PaymentMethod.COD,
        PromotionType.VOUCHER,
      ),
    );

    const rows = getItems(data);

    const gross = rows.reduce(
      (sum, row) => sum.plus(requireDecimal(row.lineTotal)),
      new Prisma.Decimal(0),
    );

    const discount = rows.reduce(
      (sum, row) => sum.plus(
        requireDecimal(row.discountAmount),
      ),
      new Prisma.Decimal(0),
    );

    const net = rows.reduce(
      (sum, row) => sum.plus(requireDecimal(row.netAmount)),
      new Prisma.Decimal(0),
    );

    expect(gross.eq(requireDecimal(data.subtotal))).toBe(true);

    expect(
      discount.eq(requireDecimal(data.discountAmount)),
    ).toBe(true);

    expect(
      gross.minus(discount).eq(net),
    ).toBe(true);

    expect(
      net.plus(requireDecimal(data.shippingFee)).eq(requireDecimal(data.total)),
    ).toBe(true);
  });
});
