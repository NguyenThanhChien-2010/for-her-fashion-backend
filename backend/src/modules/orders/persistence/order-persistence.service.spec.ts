import {
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';

import {
  PaymentMethod,
  Prisma,
  PromotionType,
  StatusSource,
} from '@prisma/client';

import {
  buildOrderFinancials,
} from '../financial/order-discount-allocation.rules';

import {
  buildOrderIdempotencyIdentity,
} from '../placement/idempotency/order-idempotency.identity';

import type {
  OrderPlacementTransactionContext,
} from '../placement/order-placement-application.service';

import type {
  ValidatedOrderPlacement,
} from '../placement/order-placement-validation.service';

import type {
  ValidatedOrderSnapshot,
} from '../placement/snapshot/order-snapshot.types';

import {
  OrderPersistenceService,
  orderPersistenceInclude,
} from './order-persistence.service';

describe('M06 Order Persistence Service', () => {
  const create = jest.fn();

  const tx = {
    order: {
      create,
    },
    orderItem: {
      create: jest.fn(),
      createMany: jest.fn(),
    },
    orderStatusHistory: {
      create: jest.fn(),
    },
    inventory: {
      update: jest.fn(),
    },
    birthdayUsage: {
      create: jest.fn(),
    },
    syncOutbox: {
      create: jest.fn(),
    },
    payment: {
      create: jest.fn(),
    },
    paymentSummary: {
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const service = new OrderPersistenceService();

  const now = new Date(
    '2026-12-05T09:00:00.000Z',
  );

  const userId = 1;
  const quoteId = 123;
  const key = 'persist-service-0001';

  const savedOrder = {
    id: 999,
    code: 'FH20261205EXAMPLE',
    items: [
      {
        id: 1001,
        variantId: 101,
        quantity: 2,
      },
    ],
    statusHistory: [
      {
        id: 2001,
        toStatus: 'AWAITING_CONFIRMATION',
      },
    ],
  };

  function makeContext(
    paymentMethod: PaymentMethod = PaymentMethod.COD,
  ): OrderPlacementTransactionContext {
    const snapshot: ValidatedOrderSnapshot = {
      items: [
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
      ],
      promotion: {
        snapshotVersion: 1,
        source: 'CART',
        promotionType: PromotionType.NONE,
        promotionPercent: 0,
        promotionDiscount: 0,
        productDiscountAmount: 0,
        merchandiseSubtotal: 700000,
        requiresVerification: false,
        voucherCode: null,
        paymentMethod,
        address: {
          recipientName: 'Local Customer',
          phone: '0901234567',
          email: 'customer@example.test',
          addressLine: '12 Test Street',
          province: 'TP.HCM',
          ward: null,
          district: null,
          postalCode: null,
        },
      },
      subtotal: 700000,
      merchandiseSubtotal: 700000,
      discountAmount: 0,
      shippingFee: 30000,
      totalAmount: 730000,
    };

    const input = {
      quoteId: String(quoteId),
      confirmed: true,
      confirmedTotalAmount: 730000,
      note: 'Local persistence test',
    };

    // Only fields used by the real persistence mapper
    // are populated in this isolated unit-test fixture.
    const placement = {
      userId,
      quoteId,
      contextId: 12,
      snapshot,
      financial: buildOrderFinancials(snapshot),
    } as ValidatedOrderPlacement;

    return {
      tx: tx as unknown as Prisma.TransactionClient,
      placement,
      input,
      identity: buildOrderIdempotencyIdentity(
        userId,
        key,
        input,
      ),
    };
  }

  function knownError(
    code: string,
    target?: unknown,
  ): Prisma.PrismaClientKnownRequestError {
    return new Prisma.PrismaClientKnownRequestError(
      'Persistence test database error',
      {
        code,
        clientVersion: 'test',
        ...(target === undefined
          ? {}
          : {
              meta: {
                target,
              },
            }),
      },
    );
  }

  function readCreateArgs(): Prisma.OrderCreateArgs {
    expect(create).toHaveBeenCalledTimes(1);

    return create.mock.calls[0][0] as Prisma.OrderCreateArgs;
  }

  beforeEach(() => {
    jest.clearAllMocks();

    jest.useFakeTimers();
    jest.setSystemTime(now);

    create.mockResolvedValue(savedOrder);
  });

  afterEach(() => {
    jest.useRealTimers();

    expect(tx.$transaction).not.toHaveBeenCalled();

    expect(tx.orderItem.create).not.toHaveBeenCalled();

    expect(tx.orderItem.createMany).not.toHaveBeenCalled();

    expect(
      tx.orderStatusHistory.create,
    ).not.toHaveBeenCalled();

    expect(tx.inventory.update).not.toHaveBeenCalled();

    expect(tx.birthdayUsage.create).not.toHaveBeenCalled();

    expect(tx.syncOutbox.create).not.toHaveBeenCalled();

    expect(tx.payment.create).not.toHaveBeenCalled();

    expect(tx.paymentSummary.create).not.toHaveBeenCalled();
  });

  it('PS-01 returns the persisted order', async () => {
    const result = await service.create(
      makeContext(),
    );

    expect(result).toBe(savedOrder);

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('PS-02 creates the order for the authenticated customer', async () => {
    await service.create(makeContext());

    expect(readCreateArgs().data).toMatchObject({
      userId,
      checkoutQuoteId: quoteId,
      idempotencyKey: key,
      status: 'AWAITING_CONFIRMATION',
      paymentMethod: 'COD',
      paymentStatus: 'UNPAID',
      deliveryStatus: 'NOT_SHIPPED',
      paymentExpiresAt: null,
      version: 1,
    });
  });

  it('PS-03 persists the MOMO payment deadline', async () => {
    await service.create(
      makeContext(PaymentMethod.MOMO),
    );

    expect(readCreateArgs().data).toMatchObject({
      status: 'AWAITING_PAYMENT',
      paymentMethod: 'MOMO',
      paymentStatus: 'UNPAID',
      paymentExpiresAt: new Date(
        '2026-12-05T09:15:00.000Z',
      ),
    });
  });

  it('PS-04 creates nested order items', async () => {
    await service.create(makeContext());

    expect(readCreateArgs().data.items).toEqual({
      create: [
        {
          variantId: 101,
          productName: 'Product A',
          sku: 'SKU-101',
          colorName: 'Red',
          sizeCode: 'M',
          quantity: 2,
          unitPrice: new Prisma.Decimal(350000),
          lineTotal: new Prisma.Decimal(700000),
          discountAmount: new Prisma.Decimal(0),
          netAmount: new Prisma.Decimal(700000),
        },
      ],
    });
  });

  it('PS-05 creates the initial COD status history', async () => {
    await service.create(makeContext());

    expect(
      readCreateArgs().data.statusHistory,
    ).toEqual({
      create: {
        fromStatus: null,
        toStatus: 'AWAITING_CONFIRMATION',
        source: StatusSource.CUSTOMER,
        actorId: userId,
        note: 'Khách hàng tạo đơn hàng.',
        createdAt: now,
      },
    });
  });

  it('PS-06 creates the initial MOMO status history', async () => {
    await service.create(
      makeContext(PaymentMethod.MOMO),
    );

    expect(
      readCreateArgs().data.statusHistory,
    ).toMatchObject({
      create: {
        fromStatus: null,
        toStatus: 'AWAITING_PAYMENT',
        source: StatusSource.CUSTOMER,
        actorId: userId,
      },
    });
  });

  it('PS-07 uses one creation timestamp', async () => {
    await service.create(makeContext());

    const { data } = readCreateArgs();

    expect(data.createdAt).toEqual(now);

    expect(data.code).toMatch(
      /^FH20261205[0-9A-F]{16}$/,
    );

    expect(data.statusHistory).toMatchObject({
      create: {
        createdAt: now,
      },
    });
  });

  it('PS-08 persists the validated financial amounts', async () => {
    await service.create(makeContext());

    expect(readCreateArgs().data).toMatchObject({
      subtotal: new Prisma.Decimal(700000),
      discountAmount: new Prisma.Decimal(0),
      shippingFee: new Prisma.Decimal(30000),
      total: new Prisma.Decimal(730000),
    });
  });

  it('PS-09 persists shipping snapshot and hashed note', async () => {
    await service.create(makeContext());

    expect(readCreateArgs().data).toMatchObject({
      shipName: 'Local Customer',
      shipPhone: '0901234567',
      shipEmail: 'customer@example.test',
      shipAddress: '12 Test Street',
      shipProvince: 'TP.HCM',
      shipWard: null,
      shipDistrict: null,
      shipPostalCode: null,
      note: 'Local persistence test',
    });
  });

  it('PS-10 returns items and initial history in stable order', async () => {
    await service.create(makeContext());

    expect(readCreateArgs().include).toEqual(
      orderPersistenceInclude,
    );

    expect(readCreateArgs().include).toEqual({
      items: {
        orderBy: {
          id: 'asc',
        },
      },
      statusHistory: {
        orderBy: {
          id: 'asc',
        },
      },
    });
  });

  it.each([
    [['checkoutQuoteId'], 'quote.order'],
    ['orders_checkoutQuoteId_key', 'quote.order'],
    [
      ['userId', 'idempotencyKey'],
      'idempotencyKey',
    ],
    [
      ['idempotencyKey', 'userId'],
      'idempotencyKey',
    ],
    [
      'orders_userId_idempotencyKey_key',
      'idempotencyKey',
    ],
    [['code'], 'code'],
    ['orders_code_key', 'code'],
  ])(
    'PS-11 maps known unique target %p to %s',
    async (target, field) => {
      create.mockRejectedValueOnce(
        knownError('P2002', target),
      );

      await expect(
        service.create(makeContext()),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          code: 'CONFLICT',
          details: [
            {
              field,
              message: expect.any(String) as string,
            },
          ],
        },
      });

      expect(create).toHaveBeenCalledTimes(1);
    },
  );

  it('PS-12 preserves an unknown unique violation', async () => {
    const error = knownError(
      'P2002',
      ['unknownField'],
    );

    create.mockRejectedValueOnce(error);

    await expect(
      service.create(makeContext()),
    ).rejects.toBe(error);
  });

  it('PS-13 preserves a unique violation without metadata', async () => {
    const error = knownError('P2002');

    create.mockRejectedValueOnce(error);

    await expect(
      service.create(makeContext()),
    ).rejects.toBe(error);
  });

  it('PS-14 delegates transaction conflicts to the caller', async () => {
    const error = knownError('P2034');

    create.mockRejectedValueOnce(error);

    await expect(
      service.create(makeContext()),
    ).rejects.toBe(error);
  });

  it('PS-15 preserves foreign key violations', async () => {
    const error = knownError('P2003');

    create.mockRejectedValueOnce(error);

    await expect(
      service.create(makeContext()),
    ).rejects.toBe(error);
  });

  it('PS-16 preserves unexpected database errors', async () => {
    const error = new Error(
      'Database unavailable',
    );

    create.mockRejectedValueOnce(error);

    await expect(
      service.create(makeContext()),
    ).rejects.toBe(error);
  });

  it('PS-17 rejects inconsistent data before writing', async () => {
    const context = makeContext();

    context.placement.financial.totalAmount++;

    await expect(
      service.create(context),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('PS-18 does not retry a code collision inside the transaction', async () => {
    create.mockRejectedValueOnce(
      knownError('P2002', ['code']),
    );

    await expect(
      service.create(makeContext()),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('PS-19 does not modify the validated placement', async () => {
    const context = makeContext();

    const before = JSON.stringify({
      placement: context.placement,
      identity: context.identity,
      input: context.input,
    });

    await service.create(context);

    expect(
      JSON.stringify({
        placement: context.placement,
        identity: context.identity,
        input: context.input,
      }),
    ).toBe(before);
  });

  it('PS-20 preserves a malformed unique target', async () => {
    const error = knownError(
      'P2002',
      ['code', 123],
    );

    create.mockRejectedValueOnce(error);

    await expect(
      service.create(makeContext()),
    ).rejects.toBe(error);
  });
});
