import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  Prisma,
  PromotionType,
} from '@prisma/client';

import type {
  OrderQuoteValidationService,
} from './order-quote-validation.service';

import type {
  OrderPriceRevalidationService,
} from './revalidation/order-price-revalidation.service';

import type {
  OrderPromotionRevalidationService,
} from './revalidation/order-promotion-revalidation.service';

import {
  OrderPlacementValidationService,
} from './order-placement-validation.service';

describe('M06 Order Placement Validation Integration', () => {
  let service: OrderPlacementValidationService;

  const validateQuote = jest.fn();
  const revalidatePrice = jest.fn();
  const revalidatePromotion = jest.fn();

  const createOrder = jest.fn();
  const createOrderItem = jest.fn();
  const updateInventory = jest.fn();
  const createBirthdayUsage = jest.fn();
  const createOutbox = jest.fn();

  const tx = {
    order: {
      create: createOrder,
    },

    orderItem: {
      create: createOrderItem,
    },

    inventory: {
      update: updateInventory,
    },

    birthdayUsage: {
      create: createBirthdayUsage,
    },

    syncOutbox: {
      create: createOutbox,
    },
  } as unknown as Prisma.TransactionClient;

  const userId = 7;

  const request = {
    quoteId: '13',
    confirmedTotalAmount: 730_000,
    confirmed: true,
  };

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

  function makeQuote() {
    return {
      id: 13,
      contextId: 12,

      subtotal: new Prisma.Decimal(700_000),
      discountAmount: new Prisma.Decimal(0),
      shippingFee: new Prisma.Decimal(30_000),
      totalAmount: new Prisma.Decimal(730_000),

      itemsSnapshot: [makeItem()],
      promotionSnapshot: makePromotion(),

      expiresAt: new Date(
        Date.now() + 60_000,
      ),

      createdAt: new Date(),

      context: {
        id: 12,
        userId,
        source: 'BUY_NOW',

        items: [makeItem()],

        expiresAt: new Date(
          Date.now() + 120_000,
        ),

        createdAt: new Date(),
      },

      order: null,
    };
  }

  function makePrepared() {
    return {
      contextId: 12,
      source: 'BUY_NOW',

      expiresAt: new Date(
        Date.now() + 120_000,
      ),

      items: [makeItem()],

      subtotal: 700_000,
      merchandiseSubtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    };
  }

  function makeCurrentPromotion() {
    return {
      promotion: {
        promotionType: PromotionType.NONE,
        promotionPercent: 0,
        discountAmount: 0,
        requiresVerification: false,
        voucherCode: null,
      },

      totals: {
        subtotal: 700_000,
        merchandiseSubtotal: 700_000,
        discountAmount: 0,
        shippingFee: 30_000,
        totalAmount: 730_000,
      },
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    service =
      new OrderPlacementValidationService(
        {
          validate: validateQuote,
        } as unknown as OrderQuoteValidationService,

        {
          revalidate: revalidatePrice,
        } as unknown as OrderPriceRevalidationService,

        {
          revalidate: revalidatePromotion,
        } as unknown as OrderPromotionRevalidationService,
      );

    validateQuote.mockResolvedValue(
      makeQuote(),
    );

    revalidatePrice.mockResolvedValue(
      makePrepared(),
    );

    revalidatePromotion.mockResolvedValue(
      makeCurrentPromotion(),
    );
  });

  afterEach(() => {
    expect(createOrder)
      .not.toHaveBeenCalled();

    expect(createOrderItem)
      .not.toHaveBeenCalled();

    expect(updateInventory)
      .not.toHaveBeenCalled();

    expect(createBirthdayUsage)
      .not.toHaveBeenCalled();

    expect(createOutbox)
      .not.toHaveBeenCalled();
  });

  it('VI-01 returns a fully validated placement result', async () => {
    const result = await service.validate(
      tx,
      userId,
      request,
    );

    expect(result).toMatchObject({
      userId: 7,
      quoteId: 13,
      contextId: 12,

      snapshot: {
        subtotal: 700_000,
        totalAmount: 730_000,
      },

      prepared: {
        contextId: 12,
      },

      revalidatedPromotion: {
        totals: {
          totalAmount: 730_000,
        },
      },
    });
  });

  it('VI-02 passes the same transaction and customer to all services', async () => {
    const result = await service.validate(
      tx,
      userId,
      request,
    );

    expect(validateQuote)
      .toHaveBeenCalledWith(
        tx,
        userId,
        request,
      );

    expect(revalidatePrice)
      .toHaveBeenCalledWith(
        tx,
        userId,
        12,
        result.snapshot,
      );

    expect(revalidatePromotion)
      .toHaveBeenCalledWith(
        tx,
        userId,
        result.prepared,
        result.snapshot,
      );
  });

  it('VI-03 executes the validation services in the correct order', async () => {
    await service.validate(
      tx,
      userId,
      request,
    );

    expect(validateQuote)
      .toHaveBeenCalledTimes(1);

    expect(revalidatePrice)
      .toHaveBeenCalledTimes(1);

    expect(revalidatePromotion)
      .toHaveBeenCalledTimes(1);

    expect(
      validateQuote.mock.invocationCallOrder[0],
    ).toBeLessThan(
      revalidatePrice.mock.invocationCallOrder[0],
    );

    expect(
      revalidatePrice.mock.invocationCallOrder[0],
    ).toBeLessThan(
      revalidatePromotion.mock.invocationCallOrder[0],
    );
  });

  it('VI-04 stops when quote validation fails', async () => {
    const error = new NotFoundException(
      'Quote not found',
    );

    validateQuote.mockRejectedValue(error);

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBe(error);

    expect(revalidatePrice)
      .not.toHaveBeenCalled();

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-05 stops when the item snapshot is invalid', async () => {
    validateQuote.mockResolvedValue({
      ...makeQuote(),
      itemsSnapshot: [],
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePrice)
      .not.toHaveBeenCalled();

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-06 stops when the promotion snapshot is invalid', async () => {
    validateQuote.mockResolvedValue({
      ...makeQuote(),
      promotionSnapshot: null,
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePrice)
      .not.toHaveBeenCalled();

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-07 stops when stored quote totals are inconsistent', async () => {
    validateQuote.mockResolvedValue({
      ...makeQuote(),

      discountAmount: new Prisma.Decimal(
        100,
      ),
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePrice)
      .not.toHaveBeenCalled();

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-08 stops when checkout context items do not match', async () => {
    const quote = makeQuote();

    quote.context.items[0].quantity = 3;

    validateQuote.mockResolvedValue(quote);

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePrice)
      .not.toHaveBeenCalled();

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-09 stops when current prices or stock are invalid', async () => {
    const error = new ConflictException(
      'Current price or stock changed',
    );

    revalidatePrice.mockRejectedValue(error);

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBe(error);

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-10 stops when promotion revalidation fails', async () => {
    const error = new ConflictException(
      'Voucher expired',
    );

    revalidatePromotion.mockRejectedValue(
      error,
    );

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBe(error);
  });

  it('VI-11 rejects a pending birthday snapshot', async () => {
    const quote = makeQuote();

    validateQuote.mockResolvedValue({
      ...quote,

      promotionSnapshot: {
        ...quote.promotionSnapshot,

        promotionType: 'BIRTHDAY',
        requiresVerification: true,
      },
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(revalidatePrice)
      .not.toHaveBeenCalled();

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-12 rejects a quote expiring during price revalidation', async () => {
    const quote = makeQuote();

    validateQuote.mockResolvedValue(quote);

    revalidatePrice.mockImplementation(() => {
      quote.expiresAt.setTime(
        Date.now() - 1,
      );

      return Promise.resolve(
        makePrepared(),
      );
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-13 rejects a quote expiring during promotion revalidation', async () => {
    const quote = makeQuote();

    validateQuote.mockResolvedValue(quote);

    revalidatePromotion.mockImplementation(() => {
      quote.expiresAt.setTime(
        Date.now() - 1,
      );

      return Promise.resolve(
        makeCurrentPromotion(),
      );
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('VI-14 rejects a context expiring during validation', async () => {
    const quote = makeQuote();

    validateQuote.mockResolvedValue(quote);

    revalidatePrice.mockImplementation(() => {
      quote.context.expiresAt.setTime(
        Date.now() - 1,
      );

      return Promise.resolve(
        makePrepared(),
      );
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-15 rejects an expired prepared checkout', async () => {
    revalidatePrice.mockResolvedValue({
      ...makePrepared(),

      expiresAt: new Date(
        Date.now() - 1,
      ),
    });

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-16 rejects a final amount different from the confirmed amount', async () => {
    const promotion = makeCurrentPromotion();

    promotion.totals.totalAmount = 730_001;

    revalidatePromotion.mockResolvedValue(
      promotion,
    );

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('VI-17 preserves infrastructure errors', async () => {
    const error = new Error(
      'Database operation failed',
    );

    revalidatePrice.mockRejectedValue(error);

    await expect(
      service.validate(
        tx,
        userId,
        request,
      ),
    ).rejects.toBe(error);

    expect(revalidatePromotion)
      .not.toHaveBeenCalled();
  });

  it('VI-18 does not mutate the persisted quote or request', async () => {
    const quote = makeQuote();

    const before = JSON.stringify({
      quote,
      request,
    });

    validateQuote.mockResolvedValue(quote);

    await service.validate(
      tx,
      userId,
      request,
    );

    expect(
      JSON.stringify({
        quote,
        request,
      }),
    ).toBe(before);
  });


  describe('financial allocation integration', () => {
    it('PF-01 returns financial data for a valid placement', async () => {
      const result = await service.validate(
        tx,
        userId,
        request,
      );

      expect(result.financial).toMatchObject({
        subtotal: 700_000,
        merchandiseSubtotal: 700_000,
        productDiscountAmount: 0,
        promotionDiscountAmount: 0,
        discountAmount: 0,
        merchandiseNetAmount: 700_000,
        shippingFee: 30_000,
        totalAmount: 730_000,
      });

      expect(result.financial.items).toEqual([
        expect.objectContaining({
          quantity: 2,
          unitPrice: 350_000,
          lineTotal: 700_000,
          discountAmount: 0,
          netAmount: 700_000,
        }),
      ]);
    });

    it('PF-02 preserves quote financial totals', async () => {
      const result = await service.validate(
        tx,
        userId,
        request,
      );

      expect(result.financial.subtotal)
        .toBe(result.snapshot.subtotal);

      expect(result.financial.discountAmount)
        .toBe(result.snapshot.discountAmount);

      expect(result.financial.shippingFee)
        .toBe(result.snapshot.shippingFee);

      expect(result.financial.totalAmount)
        .toBe(result.snapshot.totalAmount);

      expect(result.financial.totalAmount)
        .toBe(request.confirmedTotalAmount);
    });

    it('PF-03 preserves the sum of financial order lines', async () => {
      const result = await service.validate(
        tx,
        userId,
        request,
      );

      const gross = result.financial.items.reduce(
        (sum, item) => sum + item.lineTotal,
        0,
      );

      const discount = result.financial.items.reduce(
        (sum, item) => sum + item.discountAmount,
        0,
      );

      const net = result.financial.items.reduce(
        (sum, item) => sum + item.netAmount,
        0,
      );

      expect(gross).toBe(result.financial.subtotal);

      expect(discount)
        .toBe(result.financial.discountAmount);

      expect(net + result.financial.shippingFee)
        .toBe(result.financial.totalAmount);
    });

    it('PF-04 rejects a mismatched revalidated promotion amount', async () => {
      const current = makeCurrentPromotion();

      revalidatePromotion.mockResolvedValue({
        ...current,
        promotion: {
          ...current.promotion,
          discountAmount: 1,
        },
      });

      await expect(
        service.validate(tx, userId, request),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('PF-05 preserves failures from promotion revalidation', async () => {
      const error = new ConflictException(
        'Promotion changed',
      );

      revalidatePromotion.mockRejectedValue(error);

      await expect(
        service.validate(tx, userId, request),
      ).rejects.toBe(error);
    });
  });

});
