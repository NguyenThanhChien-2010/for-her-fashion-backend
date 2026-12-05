import { InternalServerErrorException } from '@nestjs/common';

import {
  DeliveryStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  PromotionType,
} from '@prisma/client';

import {
  mapOrderCreationResponse,
} from './order-creation-response.mapper';

import type {
  OrderCreationResponseMetadata,
} from './order-creation-response.mapper';

import type {
  PersistedOrder,
} from '../persistence/order-persistence.service';

describe('OrderCreationResponseMapper', () => {
  const createdAt = new Date('2026-12-05T11:00:00.000Z');

  const expiresAt = new Date('2026-12-05T11:15:00.000Z');

  function money(value: number | string): Prisma.Decimal {
    return new Prisma.Decimal(value);
  }

  function fixture(
    paymentMethod: PaymentMethod = PaymentMethod.COD,
  ) {
    const order: PersistedOrder = {
      id: 101,
      code: 'FH202612050001',
      userId: 7,
      checkoutQuoteId: 11,
      idempotencyKey: 'private-key-0001',

      version: 1,

      status:
        paymentMethod === PaymentMethod.COD
          ? 'AWAITING_CONFIRMATION'
          : 'AWAITING_PAYMENT',

      paymentMethod,
      paymentStatus: PaymentStatus.UNPAID,
      deliveryStatus: DeliveryStatus.NOT_SHIPPED,

      paymentExpiresAt:
        paymentMethod === PaymentMethod.COD
          ? null
          : new Date(expiresAt),

      deliveredAt: null,
      deliveryUnsuccessfulAt: null,

      subtotal: money(350_000),
      discountAmount: money(35_000),
      shippingFee: money(30_000),
      total: money(345_000),

      promotionType: PromotionType.MEMBER,
      promotionPercent: money(10),

      voucherId: null,
      voucherCode: null,

      membershipTierName: 'VIP',
      membershipPolicyVersion: 1,

      shipName: 'Test Recipient',
      shipPhone: '0901234567',
      shipEmail: 'test@example.com',
      shipAddress: '12 Nguyen Trai',
      shipWard: 'Ben Thanh',
      shipDistrict: null,
      shipProvince: 'TP.HCM',
      shipPostalCode: null,

      note: 'Test order',
      cancelReason: null,

      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),

      items: [
        {
          id: 201,
          orderId: 101,
          variantId: 301,

          productName: 'Test Product',
          sku: 'TEST-RED-M',

          colorName: 'Red',
          sizeCode: 'M',

          quantity: 1,
          unitPrice: money(350_000),
          lineTotal: money(350_000),
          discountAmount: money(35_000),
          netAmount: money(315_000),
        },
      ],

      statusHistory: [],
    };

    const metadata: OrderCreationResponseMetadata = {
      customerName: 'Test Customer',
      imagesByVariantId: new Map([
        [
          301,
          {
            fileId: '401',
            url: 'https://cdn.example.com/products/401.jpg',
          },
        ],
      ]),
    };

    return {
      order,
      metadata,
    };
  }

  it('MAP-01 maps the complete COD response', () => {
    const { order, metadata } = fixture();

    expect(mapOrderCreationResponse(order, metadata)).toEqual({
      id: '101',
      code: 'FH202612050001',
      customerId: '7',
      customerName: 'Test Customer',

      createdAt: createdAt.toISOString(),

      status: 'AWAITING_CONFIRMATION',
      deliveryStatus: 'NOT_SHIPPED',
      paymentStatus: 'UNPAID',
      paymentMethod: 'COD',

      items: [
        {
          id: '201',
          variantId: '301',
          sku: 'TEST-RED-M',
          productName: 'Test Product',
          colorName: 'Red',
          sizeCode: 'M',
          image: {
            fileId: '401',
            url: 'https://cdn.example.com/products/401.jpg',
          },
          quantity: 1,
          unitPrice: 350_000,
          discountAmount: 35_000,
          netAmount: 315_000,
        },
      ],

      address: {
        recipientName: 'Test Recipient',
        phone: '0901234567',
        addressLine: '12 Nguyen Trai, Ben Thanh, TP.HCM',
      },

      shipping: {
        carrierName: null,
        trackingCode: null,
        status: 'NOT_SHIPPED',
        estimatedDeliveryFrom: null,
        estimatedDeliveryTo: null,
      },

      subtotal: 350_000,
      discountAmount: 35_000,
      shippingFee: 30_000,
      totalAmount: 345_000,

      paymentExpiresAt: null,
      kiotOrderCode: null,
      syncStatus: 'PENDING',

      version: 1,
      note: 'Test order',
    });
  });

  it('MAP-02 maps a MoMo order awaiting payment', () => {
    const { order, metadata } = fixture(PaymentMethod.MOMO);

    const result = mapOrderCreationResponse(order, metadata);

    expect(result.status).toBe('AWAITING_PAYMENT');
    expect(result.paymentMethod).toBe('MOMO');
    expect(result.paymentStatus).toBe('UNPAID');
    expect(result.paymentExpiresAt).toBe(expiresAt.toISOString());
  });

  it('MAP-03 converts internal IDs to strings', () => {
    const { order, metadata } = fixture();

    const result = mapOrderCreationResponse(order, metadata);

    expect(result.id).toBe('101');
    expect(result.customerId).toBe('7');
    expect(result.items[0].id).toBe('201');
    expect(result.items[0].variantId).toBe('301');
  });

  it.each([0, -1, 1.5, 2_147_483_648, NaN])(
    'MAP-04 rejects invalid order ID %s',
    (id) => {
      const { order, metadata } = fixture();

      order.id = id;

      expect(() =>
        mapOrderCreationResponse(order, metadata),
      ).toThrow(InternalServerErrorException);
    },
  );

  it('MAP-05 converts Decimal money to integers', () => {
    const { order, metadata } = fixture();

    const result = mapOrderCreationResponse(order, metadata);

    expect(Number.isInteger(result.subtotal)).toBe(true);
    expect(Number.isInteger(result.totalAmount)).toBe(true);
    expect(result.totalAmount).toBe(345_000);
    expect(result.items[0].netAmount).toBe(315_000);
  });

  it.each([
    '-1',
    '0.5',
    '1000000000000',
    'NaN',
    'Infinity',
  ])(
    'MAP-06 rejects invalid money %s',
    (value) => {
      const { order, metadata } = fixture();

      order.subtotal = money(value);

      expect(() =>
        mapOrderCreationResponse(order, metadata),
      ).toThrow(InternalServerErrorException);
    },
  );

  it('MAP-07 rejects inconsistent order totals', () => {
    const { order, metadata } = fixture();

    order.total = money(345_001);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('financialTotals');
  });

  it('MAP-08 rejects discount exceeding subtotal', () => {
    const { order, metadata } = fixture();

    order.discountAmount = money(350_001);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('financialTotals');
  });

  it('MAP-09 rejects an empty order', () => {
    const { order, metadata } = fixture();

    order.items = [];

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow(InternalServerErrorException);
  });

  it('MAP-10 rejects an item belonging to another order', () => {
    const { order, metadata } = fixture();

    order.items[0].orderId = 999;

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('items.identity');
  });

  it('MAP-11 rejects duplicate item IDs', () => {
    const { order, metadata } = fixture();

    order.items.push({
      ...order.items[0],
      variantId: 302,
    });

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('items.identity');
  });

  it('MAP-12 rejects duplicate variants', () => {
    const { order, metadata } = fixture();

    order.items.push({
      ...order.items[0],
      id: 202,
    });

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('items.identity');
  });

  it.each([0, -1, 0.5, NaN, 2_147_483_648])(
    'MAP-13 rejects invalid item quantity %s',
    (quantity) => {
      const { order, metadata } = fixture();

      order.items[0].quantity = quantity;

      expect(() =>
        mapOrderCreationResponse(order, metadata),
      ).toThrow('items.identity');
    },
  );

  it('MAP-14 rejects inconsistent line total', () => {
    const { order, metadata } = fixture();

    order.items[0].lineTotal = money(350_001);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('items.financialTotals');
  });

  it('MAP-15 rejects inconsistent net amount', () => {
    const { order, metadata } = fixture();

    order.items[0].netAmount = money(315_001);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('items.financialTotals');
  });

  it('MAP-16 rejects inconsistent aggregate totals', () => {
    const { order, metadata } = fixture();

    order.subtotal = money(350_001);
    order.total = money(345_001);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('items.aggregateTotals');
  });

  it('MAP-17 rejects an invalid initial version', () => {
    const { order, metadata } = fixture();

    order.version = 2;

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('initialState');
  });

  it('MAP-18 rejects an already paid order', () => {
    const { order, metadata } = fixture();

    order.paymentStatus = PaymentStatus.PAID;

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('initialState');
  });

  it('MAP-19 rejects an already shipped order', () => {
    const { order, metadata } = fixture();

    order.deliveryStatus = DeliveryStatus.IN_TRANSIT;

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('initialState');
  });

  it('MAP-20 rejects an invalid COD status', () => {
    const { order, metadata } = fixture();

    order.status = 'AWAITING_PAYMENT';

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('COD');
  });

  it('MAP-21 rejects a COD payment expiry', () => {
    const { order, metadata } = fixture();

    order.paymentExpiresAt = new Date(expiresAt);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('COD');
  });

  it('MAP-22 rejects MoMo without payment expiry', () => {
    const { order, metadata } = fixture(PaymentMethod.MOMO);

    order.paymentExpiresAt = null;

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('MOMO');
  });

  it('MAP-23 rejects MoMo expiry equal to creation time', () => {
    const { order, metadata } = fixture(PaymentMethod.MOMO);

    order.paymentExpiresAt = new Date(createdAt);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('MOMO');
  });

  it('MAP-24 rejects an invalid creation date', () => {
    const { order, metadata } = fixture();

    order.createdAt = new Date(NaN);

    expect(() =>
      mapOrderCreationResponse(order, metadata),
    ).toThrow('createdAt');
  });

  it('MAP-25 rejects an empty customer name', () => {
    const { order, metadata } = fixture();

    expect(() =>
      mapOrderCreationResponse(order, {
        ...metadata,
        customerName: ' ',
      }),
    ).toThrow('customerName');
  });

  it('MAP-26 rejects missing product image metadata', () => {
    const { order, metadata } = fixture();

    expect(() =>
      mapOrderCreationResponse(order, {
        ...metadata,
        imagesByVariantId: new Map(),
      }),
    ).toThrow('items.image.fileId');
  });

  it.each(['0', '-1', '1.5', 'abc', ''])(
    'MAP-27 rejects invalid image file ID %s',
    (fileId) => {
      const { order, metadata } = fixture();

      expect(() =>
        mapOrderCreationResponse(order, {
          ...metadata,
          imagesByVariantId: new Map([
            [
              301,
              {
                fileId,
                url: 'https://cdn.example.com/test.jpg',
              },
            ],
          ]),
        }),
      ).toThrow('items.image.fileId');
    },
  );

  it('MAP-28 rejects an empty image URL', () => {
    const { order, metadata } = fixture();

    expect(() =>
      mapOrderCreationResponse(order, {
        ...metadata,
        imagesByVariantId: new Map([
          [
            301,
            {
              fileId: '401',
              url: ' ',
            },
          ],
        ]),
      }),
    ).toThrow('items.image.url');
  });

  it('MAP-29 maps the complete shipping address', () => {
    const { order, metadata } = fixture();

    order.shipDistrict = 'District 1';

    const result = mapOrderCreationResponse(order, metadata);

    expect(result.address.addressLine).toBe(
      '12 Nguyen Trai, Ben Thanh, District 1, TP.HCM',
    );
  });

  it('MAP-30 omits missing optional address levels', () => {
    const { order, metadata } = fixture();

    order.shipWard = null;
    order.shipDistrict = null;

    const result = mapOrderCreationResponse(order, metadata);

    expect(result.address.addressLine).toBe(
      '12 Nguyen Trai, TP.HCM',
    );
  });

  it.each(['abc', '123', '090 123 4567', ''])(
    'MAP-31 rejects invalid phone %s',
    (phone) => {
      const { order, metadata } = fixture();

      order.shipPhone = phone;

      expect(() =>
        mapOrderCreationResponse(order, metadata),
      ).toThrow('address.phone');
    },
  );

  it('MAP-32 preserves a null order note', () => {
    const { order, metadata } = fixture();

    order.note = null;

    expect(
      mapOrderCreationResponse(order, metadata).note,
    ).toBeNull();
  });

  it('MAP-33 produces a JSON serializable response', () => {
    const { order, metadata } = fixture();

    const result = mapOrderCreationResponse(order, metadata);

    const json = JSON.stringify(result);

    const restored: unknown = JSON.parse(json);

    expect(restored).toEqual(result);
  });

  it('MAP-34 does not expose internal persistence fields', () => {
    const { order, metadata } = fixture();

    const result = mapOrderCreationResponse(order, metadata);

    for (const field of [
      'userId',
      'checkoutQuoteId',
      'idempotencyKey',
      'membershipPolicyVersion',
      'statusHistory',
      'shipEmail',
      'updatedAt',
      'inventory',
      'outbox',
      'requestHash',
    ]) {
      expect(result).not.toHaveProperty(field);
    }

    expect(result.items[0]).not.toHaveProperty('orderId');
  });

  it('MAP-35 maps multiple item snapshots correctly', () => {
    const { order, metadata } = fixture();

    order.items.push({
      ...order.items[0],
      id: 202,
      variantId: 302,
      sku: 'TEST-BLUE-L',
      colorName: 'Blue',
      sizeCode: 'L',
      quantity: 2,
      unitPrice: money(100_000),
      lineTotal: money(200_000),
      discountAmount: money(20_000),
      netAmount: money(180_000),
    });

    order.subtotal = money(550_000);
    order.discountAmount = money(55_000);
    order.total = money(525_000);

    const result = mapOrderCreationResponse(order, {
      ...metadata,
      imagesByVariantId: new Map([
        ...metadata.imagesByVariantId,
        [
          302,
          {
            fileId: '402',
            url: 'https://cdn.example.com/products/402.jpg',
          },
        ],
      ]),
    });

    expect(result.items).toHaveLength(2);

    expect(result.items[1]).toMatchObject({
      id: '202',
      variantId: '302',
      quantity: 2,
      unitPrice: 100_000,
      discountAmount: 20_000,
      netAmount: 180_000,
      image: {
        fileId: '402',
      },
    });

    expect(result.subtotal).toBe(550_000);
    expect(result.discountAmount).toBe(55_000);
    expect(result.totalAmount).toBe(525_000);
  });

  it('MAP-36 preserves source values during mapping', () => {
    const { order, metadata } = fixture();

    const before = JSON.stringify(order);

    mapOrderCreationResponse(order, metadata);

    expect(JSON.stringify(order)).toBe(before);
    expect(metadata.imagesByVariantId.size).toBe(1);
  });
});
