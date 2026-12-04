import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  ProductStatus,
  SyncState,
} from '@prisma/client';

import type { Prisma } from '@prisma/client';

import {
  calculateQuoteTotals,
  CheckoutQuoteService,
} from './checkout-quote.service';

function makeVariant(
  quantity = 5,
  syncStatus: SyncState = SyncState.CONFIRMED,
) {
  return {
    id: 2,
    sku: 'M06TEST01',
    price: 350_000,
    isActive: true,
    colorDisplayLabel: null,
    sizeDisplayLabel: null,
    color: {
      id: 1,
      name: 'Red',
      hex: '#FF0000',
    },
    size: {
      code: 'M',
      name: 'M',
    },
    inventory: {
      quantity,
      syncStatus,
    },
    product: {
      id: 1,
      name: 'M06 Test Product',
      slug: 'm06-test-product',
      status: ProductStatus.ACTIVE,
      price: 350_000,
      discountPercent: 0,
      images: [],
    },
  };
}

function makeContext() {
  return {
    id: 9,
    userId: 7,
    source: 'BUY_NOW',
    expiresAt: new Date(Date.now() + 60_000),
    items: [
      {
        id: '2',
        variantId: '2',
        quantity: 2,
        unitPrice: 1,
      },
    ],
  };
}

function fixture() {
  const context = makeContext();

  const tx = {
    checkoutContext: {
      findFirst: jest.fn().mockResolvedValue(context),
    },
    productVariant: {
      findMany: jest.fn().mockResolvedValue([
        makeVariant(),
      ]),
    },
  };

  return {
    service: new CheckoutQuoteService(),
    context,
    tx,
    client: tx as unknown as Prisma.TransactionClient,
  };
}

describe('M06 calculateQuoteTotals', () => {
  it('01 calculates subtotal and shipping fee', () => {
    expect(
      calculateQuoteTotals([
        {
          originalUnitPrice: 350_000,
          unitPrice: 350_000,
          quantity: 2,
        },
      ]),
    ).toEqual({
      subtotal: 700_000,
      merchandiseSubtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    });
  });

  it('02 calculates product discount correctly', () => {
    expect(
      calculateQuoteTotals([
        {
          originalUnitPrice: 350_000,
          unitPrice: 315_000,
          quantity: 2,
        },
      ]),
    ).toEqual({
      subtotal: 700_000,
      merchandiseSubtotal: 630_000,
      discountAmount: 70_000,
      shippingFee: 30_000,
      totalAmount: 660_000,
    });
  });

  it('03 rejects empty items', () => {
    expect(() => calculateQuoteTotals([]))
      .toThrow(UnprocessableEntityException);
  });

  it('04 rejects invalid price or quantity', () => {
    expect(() =>
      calculateQuoteTotals([
        {
          originalUnitPrice: 100,
          unitPrice: 101,
          quantity: 1,
        },
      ]),
    ).toThrow(UnprocessableEntityException);

    expect(() =>
      calculateQuoteTotals([
        {
          originalUnitPrice: 100,
          unitPrice: 100,
          quantity: 0,
        },
      ]),
    ).toThrow(UnprocessableEntityException);
  });

  it('05 rejects excessive promotion discount', () => {
    expect(() =>
      calculateQuoteTotals([
        {
          originalUnitPrice: 100,
          unitPrice: 100,
          quantity: 1,
        },
      ], 101),
    ).toThrow(UnprocessableEntityException);
  });
});

describe('M06 CheckoutQuoteService', () => {
  it('06 reads current server price', async () => {
    const { service, client, tx } = fixture();

    await expect(
      service.prepare(client, 7, '9'),
    ).resolves.toMatchObject({
      contextId: 9,
      subtotal: 700_000,
      totalAmount: 730_000,
      items: [
        expect.objectContaining({
          variantId: '2',
          quantity: 2,
          unitPrice: 350_000,
        }),
      ],
    });

    expect(
      tx.checkoutContext.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        id: 9,
        userId: 7,
      },
    });
  });

  it('07 hides context belonging to another customer', async () => {
    const { service, client, tx } = fixture();

    tx.checkoutContext.findFirst.mockResolvedValue(null);

    await expect(
      service.prepare(client, 8, '9'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(
      tx.checkoutContext.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        id: 9,
        userId: 8,
      },
    });

    expect(
      tx.productVariant.findMany,
    ).not.toHaveBeenCalled();
  });

  it('08 rejects expired checkout context', async () => {
    const { service, client, tx, context } = fixture();

    tx.checkoutContext.findFirst.mockResolvedValue({
      ...context,
      expiresAt: new Date(Date.now() - 1000),
    });

    await expect(
      service.prepare(client, 7, '9'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(
      tx.productVariant.findMany,
    ).not.toHaveBeenCalled();
  });

  it('09 rejects missing SKU', async () => {
    const { service, client, tx } = fixture();

    tx.productVariant.findMany.mockResolvedValue([]);

    await expect(
      service.prepare(client, 7, '9'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('10 rejects insufficient stock', async () => {
    const { service, client, tx } = fixture();

    tx.productVariant.findMany.mockResolvedValue([
      makeVariant(1),
    ]);

    await expect(
      service.prepare(client, 7, '9'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('11 rejects unconfirmed inventory', async () => {
    const { service, client, tx } = fixture();

    tx.productVariant.findMany.mockResolvedValue([
      makeVariant(5, SyncState.PENDING),
    ]);

    await expect(
      service.prepare(client, 7, '9'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('12 rejects duplicated variant in context', async () => {
    const { service, client, tx, context } = fixture();

    tx.checkoutContext.findFirst.mockResolvedValue({
      ...context,
      items: [
        context.items[0],
        context.items[0],
      ],
    });

    await expect(
      service.prepare(client, 7, '9'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(
      tx.productVariant.findMany,
    ).not.toHaveBeenCalled();
  });
});


const quoteRequest = {
  checkoutContextId: '9',
  address: {
    recipientName: 'Customer M06 Test',
    phone: '0901234567',
    addressLine: 'Ho Chi Minh City',
  },
  paymentMethod: 'COD',
  promotionType: 'NONE',
} as const;

function persistenceFixture() {
  const base = fixture();

  const create = jest.fn().mockResolvedValue({
    id: 11,
  });

  Object.assign(base.tx, {
    checkoutQuote: {
      create,
    },
  });

  return {
    ...base,
    create,
  };
}

describe('M06 CheckoutQuote persistence', () => {
  it('13 saves quote and snapshots', async () => {
    const {
      service,
      client,
      context,
      create,
    } = persistenceFixture();

    const result = await service.create(
      client,
      7,
      quoteRequest,
    );

    expect(result).toMatchObject({
      id: '11',
      checkoutContextId: '9',
      subtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
      currency: 'VND',
      promotionType: 'NONE',
      promotionPercent: 0,
      requiresVerification: false,
    });

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith({
      data: {
        contextId: 9,
        subtotal: 700_000,
        discountAmount: 0,
        shippingFee: 30_000,
        totalAmount: 730_000,
        promotionSnapshot: {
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
          address: quoteRequest.address,
        },
        itemsSnapshot: result.items,
        expiresAt: context.expiresAt,
      },
      select: {
        id: true,
      },
    });
  });

  it('14 rejects unsupported voucher promotion', async () => {
    const {
      service,
      client,
      create,
    } = persistenceFixture();

    await expect(
      service.create(client, 7, {
        ...quoteRequest,
        promotionType: 'VOUCHER',
        voucherCode: 'FORHER10',
      }),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('15 rejects unsupported member promotion', async () => {
    const {
      service,
      client,
      create,
    } = persistenceFixture();

    await expect(
      service.create(client, 7, {
        ...quoteRequest,
        promotionType: 'MEMBER',
      }),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('16 rejects unsupported birthday promotion', async () => {
    const {
      service,
      client,
      create,
    } = persistenceFixture();

    await expect(
      service.create(client, 7, {
        ...quoteRequest,
        promotionType: 'BIRTHDAY',
      }),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('17 rejects voucher code with NONE promotion', async () => {
    const {
      service,
      client,
      create,
    } = persistenceFixture();

    await expect(
      service.create(client, 7, {
        ...quoteRequest,
        voucherCode: 'FORHER10',
      }),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('18 does not save quote for missing context', async () => {
    const {
      service,
      client,
      tx,
      create,
    } = persistenceFixture();

    tx.checkoutContext.findFirst.mockResolvedValue(null);

    await expect(
      service.create(client, 7, quoteRequest),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(create).not.toHaveBeenCalled();
  });

  it('19 does not save quote with insufficient stock', async () => {
    const {
      service,
      client,
      tx,
      create,
    } = persistenceFixture();

    tx.productVariant.findMany.mockResolvedValue([
      makeVariant(1),
    ]);

    await expect(
      service.create(client, 7, quoteRequest),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(create).not.toHaveBeenCalled();
  });
});
