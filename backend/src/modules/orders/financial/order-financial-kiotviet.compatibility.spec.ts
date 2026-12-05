import {
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import type { PromotionType } from '@prisma/client';

import {
  KIOT_TEST_ORDER_NOTE,
} from '../../kiotviet/kiotviet.constants';

import {
  mapOrderToKiotViet,
  type OrderForKiotViet,
} from '../../kiotviet/orders/kiotviet-order.mapper';

import {
  buildOrderFinancials,
} from './order-discount-allocation.rules';

import type {
  OrderFinancialInput,
  OrderFinancialInputLine,
  OrderFinancialResult,
} from './order-financial.types';

describe('M06 M08 Financial Compatibility', () => {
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
      discountPercent,
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
    };
  }

  function financial(
    promotionType: PromotionType = 'NONE',
    promotionDiscount = 0,
    items: ReadonlyArray<OrderFinancialInputLine> = [
      line('1', 500_000, 20),
      line('2', 300_000),
    ],
  ): OrderFinancialResult {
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

    const shippingFee = 30_000;

    const input: OrderFinancialInput = {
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

    return buildOrderFinancials(input);
  }

  function makeOrder(
    result: OrderFinancialResult,
    overrides: Partial<OrderForKiotViet> = {},
  ): OrderForKiotViet {
    return {
      id: 1,
      code: 'FH-FIN-001',
      userId: 7,

      createdAt: new Date(
        '2026-12-05T00:00:00.000Z',
      ),

      paymentMethod: PaymentMethod.COD,
      paymentStatus: PaymentStatus.UNPAID,

      total: new Prisma.Decimal(
        result.totalAmount,
      ),

      discountAmount: new Prisma.Decimal(
        result.discountAmount,
      ),

      shippingFee: new Prisma.Decimal(
        result.shippingFee,
      ),

      note: 'Local financial compatibility test',

      shipName: 'Local Customer',
      shipPhone: '0901234567',
      shipEmail: 'customer@example.test',
      shipAddress: '12 Nguyen Trai',
      shipWard: 'Ben Thanh',
      shipDistrict: null,
      shipProvince: 'TP.HCM',

      items: result.items.map((item) => ({
        sku: `SKU-${item.variantId}`,
        productName: `Product ${item.variantId}`,

        quantity: item.quantity,

        unitPrice: new Prisma.Decimal(
          item.unitPrice,
        ),

        discountAmount: new Prisma.Decimal(
          item.discountAmount,
        ),

        variant: {
          kiotvietVariantId: item.variantId,
        },
      })),

      ...overrides,
    };
  }

  function assertPayloadTotals(
    result: OrderFinancialResult,
    payload: ReturnType<typeof mapOrderToKiotViet>,
  ): void {
    const gross = payload.orderDetails.reduce(
      (sum, item) =>
        sum + item.price * item.quantity,
      0,
    );

    expect(gross).toBe(result.subtotal);

    expect(payload.discount)
      .toBe(result.discountAmount);

    for (const item of payload.orderDetails) {
      expect(item.discount).toBe(0);
    }

    expect(
      gross - payload.discount,
    ).toBe(result.merchandiseNetAmount);

    expect(payload.orderDelivery?.price)
      .toBe(result.shippingFee);

    expect(
      gross -
      payload.discount +
      Number(payload.orderDelivery?.price),
    ).toBe(result.totalAmount);
  }

  it('FK-01 preserves product discounts without applying them twice', () => {
    const result = financial();

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.orderDetails.map(
      (item) => item.price,
    )).toEqual([500_000, 300_000]);

    expect(payload.discount).toBe(100_000);

    expect(result.totalAmount).toBe(730_000);

    assertPayloadTotals(result, payload);
  });

  it('FK-02 preserves combined product and voucher discounts', () => {
    const result = financial(
      'VOUCHER',
      70_000,
    );

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.discount).toBe(170_000);

    expect(result.totalAmount).toBe(660_000);

    expect(payload.isApplyVoucher).toBe(false);

    assertPayloadTotals(result, payload);
  });

  it.each([
    'MEMBER',
    'BIRTHDAY',
  ] as const)(
    'FK-03 preserves the aggregate %s discount',
    (promotionType) => {
      const result = financial(
        promotionType,
        30_000,
      );

      const payload = mapOrderToKiotViet(
        makeOrder(result),
        2,
        true,
      );

      expect(payload.discount).toBe(130_000);
      expect(result.totalAmount).toBe(700_000);

      assertPayloadTotals(result, payload);
    },
  );

  it('FK-04 preserves prices and quantities for multiple units', () => {
    const result = financial(
      'VOUCHER',
      63_000,
      [
        line('1', 350_000, 10, 2),
      ],
    );

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.orderDetails).toEqual([
      expect.objectContaining({
        productId: 1,
        productCode: 'SKU-1',
        price: 350_000,
        quantity: 2,
        discount: 0,
      }),
    ]);

    expect(payload.discount).toBe(133_000);
    expect(result.totalAmount).toBe(597_000);

    assertPayloadTotals(result, payload);
  });

  it('FK-05 does not mark unpaid COD as paid', () => {
    const result = financial(
      'VOUCHER',
      70_000,
    );

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.method).toBe('Cash');
    expect(payload.totalPayment).toBe(0);
    expect(payload.makeInvoice).toBe(false);

    assertPayloadTotals(result, payload);
  });

  it('FK-06 preserves the confirmed total for paid MoMo', () => {
    const result = financial(
      'VOUCHER',
      70_000,
    );

    const order = makeOrder(result, {
      paymentMethod: PaymentMethod.MOMO,
      paymentStatus: PaymentStatus.PAID,
    });

    const payload = mapOrderToKiotViet(
      order,
      2,
      true,
    );

    expect(payload.method).toBe('Transfer');
    expect(payload.totalPayment).toBe(660_000);
    expect(payload.makeInvoice).toBe(false);

    assertPayloadTotals(result, payload);
  });

  it('FK-07 keeps unpaid MoMo payment amount at zero', () => {
    const result = financial();

    const payload = mapOrderToKiotViet(
      makeOrder(result, {
        paymentMethod: PaymentMethod.MOMO,
        paymentStatus: PaymentStatus.UNPAID,
      }),
      2,
      true,
    );

    expect(payload.totalPayment).toBe(0);
    expect(payload.makeInvoice).toBe(false);
  });

  it('FK-08 preserves the exact configured test note', () => {
    const result = financial();

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.description)
      .toBe(KIOT_TEST_ORDER_NOTE);

    expect(payload.makeInvoice).toBe(false);
    expect(payload.branchId).toBe(2);
  });

  it('FK-09 preserves rounding and integer VND totals', () => {
    const result = financial(
      'VOUCHER',
      10,
      [
        line('1', 100),
        line('2', 100),
        line('3', 100),
      ],
    );

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(result.items.map(
      (item) => item.promotionDiscountAmount,
    )).toEqual([4, 3, 3]);

    expect(payload.discount).toBe(10);

    assertPayloadTotals(result, payload);
  });

  it('FK-10 handles the full merchandise discount', () => {
    const result = financial(
      'VOUCHER',
      700_000,
    );

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(result.merchandiseNetAmount).toBe(0);
    expect(result.totalAmount).toBe(30_000);

    assertPayloadTotals(result, payload);
  });

  it('FK-11 preserves large integer VND amounts', () => {
    const result = financial(
      'VOUCHER',
      333_333_333_333,
      [
        line('1', 400_000_000_000),
        line('2', 400_000_000_000),
      ],
    );

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.discount)
      .toBe(333_333_333_333);

    assertPayloadTotals(result, payload);
  });

  it('FK-12 rejects missing KiotViet variant mapping', () => {
    const result = financial();

    const order = makeOrder(result);

    order.items[0].variant.kiotvietVariantId =
      null;

    expect(() =>
      mapOrderToKiotViet(order, 2, true),
    ).toThrow('SKU-1');
  });

  it('FK-13 preserves snapshotted shipping information', () => {
    const result = financial();

    const payload = mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(payload.customer).toMatchObject({
      code: 'WEB-7',
      name: 'Local Customer',
      email: 'customer@example.test',
      contactNumber: '0901234567',
    });

    expect(payload.orderDelivery).toMatchObject({
      price: 30_000,
      locationName: 'TP.HCM',
      address: '12 Nguyen Trai, Ben Thanh, TP.HCM',
    });
  });

  it('FK-14 does not modify the supplied financial result', () => {
    const result = financial(
      'VOUCHER',
      70_000,
    );

    for (const item of result.items) {
      Object.freeze(item);
    }

    Object.freeze(result.items);
    Object.freeze(result);

    const before = JSON.stringify(result);

    mapOrderToKiotViet(
      makeOrder(result),
      2,
      true,
    );

    expect(JSON.stringify(result)).toBe(before);
  });
});
