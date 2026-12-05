import { ConflictException } from '@nestjs/common';

import type { PromotionType } from '@prisma/client';

import {
  buildOrderFinancials,
} from './order-discount-allocation.rules';

import type {
  OrderFinancialInput,
  OrderFinancialInputLine,
} from './order-financial.types';

describe('M06 Order Financial Allocation', () => {
  function line(
    variantId: string,
    originalUnitPrice: number,
    discountPercent = 0,
    quantity = 1,
  ): OrderFinancialInputLine {
    const unitPrice = Math.round(
      (
        originalUnitPrice *
        (100 - discountPercent)
      ) / 100,
    );

    return {
      variantId,
      originalUnitPrice,
      unitPrice,
      quantity,
      discountPercent,
      lineTotal: unitPrice * quantity,
    };
  }

  function fixture(
    items: ReadonlyArray<OrderFinancialInputLine> = [
      line('1', 500_000, 20),
      line('2', 300_000),
    ],
    promotionType: PromotionType = 'NONE',
    promotionDiscount = 0,
    shippingFee = 30_000,
  ): OrderFinancialInput {
    const subtotal = items.reduce(
      (sum, item) =>
        sum + item.originalUnitPrice * item.quantity,
      0,
    );

    const merchandiseSubtotal = items.reduce(
      (sum, item) => sum + item.lineTotal,
      0,
    );

    const productDiscountAmount =
      subtotal - merchandiseSubtotal;

    return {
      items,

      promotion: {
        promotionType,
        promotionDiscount,
        productDiscountAmount,
        requiresVerification: false,
      },

      subtotal,
      merchandiseSubtotal,

      discountAmount:
        productDiscountAmount + promotionDiscount,

      shippingFee,

      totalAmount:
        merchandiseSubtotal -
        promotionDiscount +
        shippingFee,
    };
  }

  it('FA-01 preserves original prices for NONE', () => {
    const result = buildOrderFinancials(fixture());

    expect(result).toMatchObject({
      subtotal: 800_000,
      merchandiseSubtotal: 700_000,
      productDiscountAmount: 100_000,
      promotionDiscountAmount: 0,
      discountAmount: 100_000,
      merchandiseNetAmount: 700_000,
      totalAmount: 730_000,
    });

    expect(result.items[0]).toEqual({
      variantId: '1',
      quantity: 1,
      unitPrice: 500_000,
      lineTotal: 500_000,
      productDiscountAmount: 100_000,
      promotionDiscountAmount: 0,
      discountAmount: 100_000,
      netAmount: 400_000,
    });
  });

  it('FA-02 allocates voucher on merchandise subtotal', () => {
    const result = buildOrderFinancials(
      fixture(undefined, 'VOUCHER', 70_000),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([40_000, 30_000]);

    expect(result.items.map(
      (item) => item.netAmount,
    )).toEqual([360_000, 270_000]);

    expect(result.discountAmount).toBe(170_000);
    expect(result.totalAmount).toBe(660_000);
  });

  it.each([
    'MEMBER',
    'BIRTHDAY',
  ] as const)(
    'FA-03 applies %s only to full price lines',
    (promotionType) => {
      const result = buildOrderFinancials(
        fixture(undefined, promotionType, 30_000),
      );

      expect(result.items.map(
        (item) => item.promotionDiscountAmount,
      )).toEqual([0, 30_000]);

      expect(result.discountAmount).toBe(130_000);
      expect(result.totalAmount).toBe(700_000);
    },
  );

  it('FA-04 respects the already capped voucher amount', () => {
    const result = buildOrderFinancials(
      fixture(undefined, 'VOUCHER', 50_000),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([28_571, 21_429]);

    expect(result.promotionDiscountAmount).toBe(50_000);
  });

  it('FA-05 allocates the rounding remainder exactly', () => {
    const result = buildOrderFinancials(
      fixture(
        [
          line('1', 100),
          line('2', 100),
          line('3', 100),
        ],
        'VOUCHER',
        10,
      ),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([4, 3, 3]);
  });

  it('FA-06 uses numeric variant ID as a stable tie breaker', () => {
    const result = buildOrderFinancials(
      fixture(
        [
          line('10', 100),
          line('2', 100),
          line('1', 100),
        ],
        'VOUCHER',
        10,
      ),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([3, 3, 4]);
  });

  it('FA-07 distributes largest remainder before variant ID', () => {
    const result = buildOrderFinancials(
      fixture(
        [
          line('1', 10),
          line('2', 20),
          line('3', 30),
        ],
        'VOUCHER',
        10,
      ),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([2, 3, 5]);
  });

  it('FA-08 handles multiple units per line', () => {
    const result = buildOrderFinancials(
      fixture(
        [
          line('1', 350_000, 10, 2),
        ],
        'VOUCHER',
        63_000,
      ),
    );

    expect(result.items[0]).toMatchObject({
      unitPrice: 350_000,
      quantity: 2,
      lineTotal: 700_000,
      productDiscountAmount: 70_000,
      promotionDiscountAmount: 63_000,
      discountAmount: 133_000,
      netAmount: 567_000,
    });

    expect(result.totalAmount).toBe(597_000);
  });

  it('FA-09 supports a full merchandise discount', () => {
    const result = buildOrderFinancials(
      fixture(undefined, 'VOUCHER', 700_000),
    );

    expect(result.merchandiseNetAmount).toBe(0);
    expect(result.totalAmount).toBe(30_000);
  });

  it('FA-10 handles a zero-price discounted line', () => {
    const result = buildOrderFinancials(
      fixture(
        [
          line('1', 100_000, 100),
          line('2', 300_000),
        ],
        'VOUCHER',
        30_000,
      ),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([0, 30_000]);
  });

  it('FA-11 preserves large integer VND allocation accuracy', () => {
    const result = buildOrderFinancials(
      fixture(
        [
          line('1', 400_000_000_000),
          line('2', 400_000_000_000),
        ],
        'VOUCHER',
        333_333_333_333,
      ),
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([
      166_666_666_667,
      166_666_666_666,
    ]);

    expect(result.promotionDiscountAmount)
      .toBe(333_333_333_333);
  });

  it('FA-12 rejects an empty order', () => {
    expect(() =>
      buildOrderFinancials(fixture([])),
    ).toThrow(ConflictException);
  });

  it('FA-13 rejects duplicate variants', () => {
    expect(() =>
      buildOrderFinancials(
        fixture([
          line('1', 100),
          line('1', 200),
        ]),
      ),
    ).toThrow(ConflictException);
  });

  it.each([
    '0',
    '-1',
    'abc',
    '01',
    '2147483648',
  ])('FA-14 rejects invalid variant ID %s', (variantId) => {
    expect(() =>
      buildOrderFinancials(
        fixture([line(variantId, 100)]),
      ),
    ).toThrow(ConflictException);
  });

  it.each([
    0,
    -1,
    1.5,
    2_147_483_648,
  ])('FA-15 rejects invalid quantity %p', (quantity) => {
    expect(() =>
      buildOrderFinancials(
        fixture([line('1', 100, 0, quantity)]),
      ),
    ).toThrow(ConflictException);
  });

  it('FA-16 rejects excessive promotion discount', () => {
    expect(() =>
      buildOrderFinancials(
        fixture(undefined, 'VOUCHER', 700_001),
      ),
    ).toThrow(ConflictException);
  });

  it('FA-17 rejects a discount for NONE', () => {
    expect(() =>
      buildOrderFinancials(
        fixture(undefined, 'NONE', 1),
      ),
    ).toThrow(ConflictException);
  });

  it.each([
    'MEMBER',
    'BIRTHDAY',
  ] as const)(
    'FA-18 rejects %s discount exceeding eligible base',
    (promotionType) => {
      expect(() =>
        buildOrderFinancials(
          fixture(undefined, promotionType, 300_001),
        ),
      ).toThrow(ConflictException);
    },
  );

  it('FA-19 rejects pending birthday verification', () => {
    const input = fixture(
      undefined,
      'BIRTHDAY',
      0,
    );

    input.promotion.requiresVerification = true;

    expect(() =>
      buildOrderFinancials(input),
    ).toThrow(ConflictException);
  });

  it.each([
    'subtotal',
    'merchandiseSubtotal',
    'discountAmount',
    'totalAmount',
  ] as const)(
    'FA-20 rejects a mismatched %s',
    (field) => {
      const input = fixture();

      expect(() =>
        buildOrderFinancials({
          ...input,
          [field]: input[field] + 1,
        }),
      ).toThrow(ConflictException);
    },
  );

  it('FA-21 rejects mismatched product discount amount', () => {
    const input = fixture();

    input.promotion.productDiscountAmount += 1;

    expect(() =>
      buildOrderFinancials(input),
    ).toThrow(ConflictException);
  });

  it.each([
    -1,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])('FA-22 rejects invalid monetary amount %p', (amount) => {
    expect(() =>
      buildOrderFinancials(
        fixture(undefined, 'VOUCHER', amount),
      ),
    ).toThrow(ConflictException);
  });

  it('FA-23 rejects a mismatched line total', () => {
    const item = line('1', 100_000);

    item.lineTotal -= 1;

    expect(() =>
      buildOrderFinancials(fixture([item])),
    ).toThrow(ConflictException);
  });

  it('FA-24 rejects invalid sale price', () => {
    const item = line('1', 100_000, 10);

    item.unitPrice = 95_000;
    item.lineTotal = 95_000;

    expect(() =>
      buildOrderFinancials(fixture([item])),
    ).toThrow(ConflictException);
  });

  it('FA-25 rejects money above the Prisma limit', () => {
    expect(() =>
      buildOrderFinancials(
        fixture([line('1', 1_000_000_000_000)]),
      ),
    ).toThrow(ConflictException);
  });

  it('FA-26 rejects a negative shipping fee', () => {
    expect(() =>
      buildOrderFinancials(
        fixture(undefined, 'NONE', 0, -1),
      ),
    ).toThrow(ConflictException);
  });

  it('FA-27 does not modify the validated input', () => {
    const input = fixture(
      undefined,
      'VOUCHER',
      70_000,
    );

    for (const item of input.items) {
      Object.freeze(item);
    }

    Object.freeze(input.items);
    Object.freeze(input.promotion);
    Object.freeze(input);

    const before = JSON.stringify(input);

    buildOrderFinancials(input);

    expect(JSON.stringify(input)).toBe(before);
  });

  it('FA-28 preserves the KiotViet aggregate equation', () => {
    const result = buildOrderFinancials(
      fixture(undefined, 'VOUCHER', 70_000),
    );

    const kiotSubtotal = result.items.reduce(
      (sum, item) =>
        sum + item.unitPrice * item.quantity,
      0,
    );

    expect(
      kiotSubtotal -
      result.discountAmount +
      result.shippingFee,
    ).toBe(result.totalAmount);
  });

  it('FA-29 preserves zero promotion discount', () => {
    const result = buildOrderFinancials(
      fixture(undefined, 'VOUCHER', 0),
    );

    expect(result.promotionDiscountAmount).toBe(0);
    expect(result.discountAmount).toBe(100_000);
  });
});
