import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import type {
  CheckoutQuoteService,
} from '../../checkout/checkout-quote.service';

import {
  validateOrderSnapshot,
} from '../snapshot/order-snapshot.validator';

import {
  OrderPriceRevalidationService,
} from './order-price-revalidation.service';

describe('M06 Order Price Revalidation', () => {
  let service: OrderPriceRevalidationService;

  const prepare = jest.fn();
  const createQuote = jest.fn();
  const createOrder = jest.fn();
  const updateInventory = jest.fn();
  const createOutbox = jest.fn();

  const tx = {
    order: {
      create: createOrder,
    },
    inventory: {
      update: updateInventory,
    },
    syncOutbox: {
      create: createOutbox,
    },
  } as unknown as Prisma.TransactionClient;

  const userId = 7;
  const contextId = 12;

  function makeItem() {
    return {
      id: '1',
      variantId: '1',
      productId: '10',
      productName: 'Local product',
      sku: 'LOCAL-SKU-001',
      slug: 'local-product',

      color: {
        id: '1',
        name: 'Red',
        hex: '#FF0000',
      },

      size: {
        code: 'M',
        label: 'Medium',
      },

      images: [],

      quantity: 2,
      selected: true,
      eligible: true,

      availableQuantity: 10,
      availability: 'AVAILABLE',
      ineligibleReason: null,

      originalUnitPrice: 350_000,
      discountPercent: 0,
      unitPrice: 350_000,
      lineTotal: 700_000,
    };
  }

  function makePromotion() {
    return {
      snapshotVersion: 1,
      source: 'BUY_NOW',

      promotionType: 'NONE',
      promotionPercent: 0,
      promotionDiscount: 0,

      productDiscountAmount: 0,
      merchandiseSubtotal: 700_000,

      requiresVerification: false,
      voucherCode: null,
      paymentMethod: 'COD',

      address: {
        recipientName: 'Local Customer',
        phone: '0901234567',
        addressLine: 'Local test address',
        email: 'customer@example.test',
        province: 'TP.HCM',
        ward: null,
        district: null,
        postalCode: null,
      },
    };
  }

  function makeSnapshot() {
    return validateOrderSnapshot({
      source: 'BUY_NOW',

      itemsSnapshot: [makeItem()],
      promotionSnapshot: makePromotion(),

      subtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    });
  }

  function makePrepared() {
    return {
      contextId,
      source: 'BUY_NOW',
      expiresAt: new Date(Date.now() + 60_000),

      items: [makeItem()],

      subtotal: 700_000,
      merchandiseSubtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    const checkout = {
      prepare,
      create: createQuote,
    } as unknown as CheckoutQuoteService;

    service = new OrderPriceRevalidationService(
      checkout,
    );

    prepare.mockResolvedValue(
      makePrepared(),
    );
  });

  afterEach(() => {
    expect(createQuote).not.toHaveBeenCalled();

    expect(createOrder).not.toHaveBeenCalled();

    expect(updateInventory).not.toHaveBeenCalled();

    expect(createOutbox).not.toHaveBeenCalled();
  });

  it('PR-01 accepts matching current prices and items', async () => {
    const prepared = makePrepared();

    prepare.mockResolvedValue(prepared);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).resolves.toBe(prepared);

    expect(prepare).toHaveBeenCalledTimes(1);

    expect(prepare).toHaveBeenCalledWith(
      tx,
      userId,
      String(contextId),
    );
  });

  it.each([
    0,
    -1,
    1.5,
    2_147_483_648,
    Number.NaN,
  ])('PR-02 rejects invalid contextId: %p', async (id) => {
    await expect(
      service.revalidate(
        tx,
        userId,
        id,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(prepare).not.toHaveBeenCalled();
  });

  it('PR-03 preserves not-found errors from checkout preparation', async () => {
    const error = new NotFoundException(
      'Checkout context not found',
    );

    prepare.mockRejectedValue(error);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBe(error);
  });

  it('PR-04 preserves stock conflicts and their error payload', async () => {
    const error = new ConflictException({
      code: 'INSUFFICIENT_STOCK',
      message: 'Stock is insufficient',
    });

    prepare.mockRejectedValue(error);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBe(error);
  });

  it('PR-05 propagates unexpected infrastructure errors', async () => {
    const error = new Error(
      'Database connection failed',
    );

    prepare.mockRejectedValue(error);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBe(error);
  });

  it('PR-06 rejects inconsistent current context identity', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),
      contextId: 99,
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-07 rejects a changed checkout source', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),
      source: 'CART',
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-08 rejects context expiration during preparation', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),
      expiresAt: new Date(Date.now() - 1),
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    300_000,
    400_000,
  ])('PR-09 rejects changed original price: %p', async (price) => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        {
          ...makeItem(),
          originalUnitPrice: price,
          unitPrice: price,
          lineTotal: price * 2,
        },
      ],

      subtotal: price * 2,
      merchandiseSubtotal: price * 2,
      totalAmount: price * 2 + 30_000,
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-10 rejects a newly discounted product', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        {
          ...makeItem(),
          discountPercent: 10,
          unitPrice: 315_000,
          lineTotal: 630_000,
        },
      ],

      merchandiseSubtotal: 630_000,
      discountAmount: 70_000,
      totalAmount: 660_000,
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    ['id', '2'],
    ['variantId', '2'],
    ['productId', '20'],
    ['productName', 'Renamed product'],
    ['sku', 'LOCAL-SKU-002'],
  ] as const)(
    'PR-11 rejects changed item metadata: %s',
    async (field, value) => {
      prepare.mockResolvedValue({
        ...makePrepared(),

        items: [
          {
            ...makeItem(),
            [field]: value,
          },
        ],
      });

      await expect(
        service.revalidate(
          tx,
          userId,
          contextId,
          makeSnapshot(),
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('PR-12 rejects a changed color name', async () => {
    const item = makeItem();

    prepare.mockResolvedValue({
      ...makePrepared(),
      items: [
        {
          ...item,

          color: {
            ...item.color,
            name: 'Blue',
          },
        },
      ],
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-13 rejects a changed size code', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        {
          ...makeItem(),

          size: {
            code: 'L',
            label: 'Large',
          },
        },
      ],
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-14 rejects a changed item quantity', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        {
          ...makeItem(),
          quantity: 3,
          lineTotal: 1_050_000,
        },
      ],

      subtotal: 1_050_000,
      merchandiseSubtotal: 1_050_000,
      totalAmount: 1_080_000,
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-15 rejects missing current items', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),
      items: [],
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-16 rejects additional current items', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        makeItem(),
        {
          ...makeItem(),
          id: '2',
          variantId: '2',
        },
      ],
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-17 rejects duplicate current variants', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        makeItem(),
        {
          ...makeItem(),
          id: '2',
        },
      ],
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('PR-18 rejects current ineligible items', async () => {
    prepare.mockResolvedValue({
      ...makePrepared(),

      items: [
        {
          ...makeItem(),
          eligible: false,
        },
      ],
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    'subtotal',
    'merchandiseSubtotal',
    'shippingFee',
    'discountAmount',
    'totalAmount',
  ] as const)(
    'PR-19 rejects inconsistent prepared %s',
    async (field) => {
      const prepared = makePrepared();

      prepare.mockResolvedValue({
        ...prepared,
        [field]: prepared[field] + 1,
      });

      await expect(
        service.revalidate(
          tx,
          userId,
          contextId,
          makeSnapshot(),
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('PR-20 accepts changed stock when the requested quantity remains available', async () => {
    const prepared = {
      ...makePrepared(),

      items: [
        {
          ...makeItem(),
          availableQuantity: 3,
        },
      ],
    };

    prepare.mockResolvedValue(prepared);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).resolves.toBe(prepared);
  });

  it('PR-21 ignores presentation-only changes', async () => {
    const prepared = {
      ...makePrepared(),

      items: [
        {
          ...makeItem(),
          slug: 'updated-product-slug',
          images: [
            {
              url: 'https://example.test/image.jpg',
            },
          ],
        },
      ],
    };

    prepare.mockResolvedValue(prepared);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).resolves.toBe(prepared);
  });

  it('PR-22 accepts a matching CART in a different item order', async () => {
    const itemA = makeItem();

    const itemB = {
      ...makeItem(),
      id: '100',
      variantId: '2',
      quantity: 1,
      lineTotal: 350_000,
    };

    const snapshot = validateOrderSnapshot({
      source: 'CART',

      itemsSnapshot: [
        itemA,
        itemB,
      ],

      promotionSnapshot: {
        ...makePromotion(),
        source: 'CART',
        merchandiseSubtotal: 1_050_000,
      },

      subtotal: 1_050_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 1_080_000,
    });

    const prepared = {
      ...makePrepared(),
      source: 'CART',

      items: [
        itemB,
        itemA,
      ],

      subtotal: 1_050_000,
      merchandiseSubtotal: 1_050_000,
      totalAmount: 1_080_000,
    };

    prepare.mockResolvedValue(prepared);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        snapshot,
      ),
    ).resolves.toBe(prepared);
  });

  it('PR-23 separates current merchandise totals from voucher discounts', async () => {
    const snapshot = validateOrderSnapshot({
      source: 'BUY_NOW',

      itemsSnapshot: [makeItem()],

      promotionSnapshot: {
        ...makePromotion(),
        promotionType: 'VOUCHER',
        promotionPercent: 10,
        promotionDiscount: 70_000,
        voucherCode: 'FORHER10',
        voucherId: 1,
        voucherVersion: 1,
      },

      subtotal: 700_000,
      discountAmount: 70_000,
      shippingFee: 30_000,
      totalAmount: 660_000,
    });

    const prepared = makePrepared();

    prepare.mockResolvedValue(prepared);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        snapshot,
      ),
    ).resolves.toBe(prepared);
  });

  it('PR-24 accepts unchanged product discounts', async () => {
    const item = {
      ...makeItem(),
      discountPercent: 10,
      unitPrice: 315_000,
      lineTotal: 630_000,
    };

    const snapshot = validateOrderSnapshot({
      source: 'BUY_NOW',

      itemsSnapshot: [item],

      promotionSnapshot: {
        ...makePromotion(),
        productDiscountAmount: 70_000,
        merchandiseSubtotal: 630_000,
      },

      subtotal: 700_000,
      discountAmount: 70_000,
      shippingFee: 30_000,
      totalAmount: 660_000,
    });

    const prepared = {
      ...makePrepared(),

      items: [item],

      merchandiseSubtotal: 630_000,
      discountAmount: 70_000,
      totalAmount: 660_000,
    };

    prepare.mockResolvedValue(prepared);

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        snapshot,
      ),
    ).resolves.toBe(prepared);
  });

  it('PR-25 preserves the supplied snapshot', async () => {
    const snapshot = makeSnapshot();

    const before = JSON.stringify(snapshot);

    await service.revalidate(
      tx,
      userId,
      contextId,
      snapshot,
    );

    expect(
      JSON.stringify(snapshot),
    ).toBe(before);
  });

  it('PR-26 converts invalid current pricing into a quote conflict', async () => {
    prepare.mockRejectedValue(
      new UnprocessableEntityException(
        'Invalid current price',
      ),
    );

    await expect(
      service.revalidate(
        tx,
        userId,
        contextId,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
