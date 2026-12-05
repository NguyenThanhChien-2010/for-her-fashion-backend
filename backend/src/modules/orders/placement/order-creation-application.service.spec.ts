import {
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';

import {
  DeliveryStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import { IdempotencyService } from '../../../common/services/idempotency.service';

import type { PrismaService } from '../../../common/database/prisma.service';

import { OrderCreationApplicationService } from './order-creation-application.service';

import { OrderPlacementApplicationService } from './order-placement-application.service';

import { ORDER_DURABLE_REPLAY_EXPIRES_AT } from './order-placement.constants';

import type { OrderDuplicateGuard } from './idempotency/order-duplicate.guard';

import type {
  OrderPlacementValidationService,
} from './order-placement-validation.service';

import type { OrderCreationOrchestrationService } from './order-creation-orchestration.service';

import type { OrderCreationMetadataService } from './order-creation-metadata.service';

import type { OrderPlacementCommand } from './order-placement.types';

import type { PersistedOrder } from '../persistence/order-persistence.service';

interface StoredClaim {
  id: bigint;
  subjectKey: string;
  scope: string;
  key: string;
  requestHash: string | null;
  state: string;
  expiresAt: Date;
  response: Prisma.JsonValue | null;
  resourceId: string | null;
}

describe('OrderCreationApplicationService', () => {
  function setup(
    paymentMethod: PaymentMethod = PaymentMethod.COD,
  ) {
    const sequence: string[] = [];

    const command: OrderPlacementCommand = {
      userId: 7,
      idempotencyKey: 'app-order-test-0001',
      input: {
        quoteId: '11',
        confirmedTotalAmount: 345_000,
        confirmed: true,
        note: 'Test order',
      },
    };

    const createdAt = new Date(
      '2026-12-05T11:00:00.000Z',
    );

    const money = (value: number) =>
      new Prisma.Decimal(value);

    const order = {
      id: 101,
      code: 'FH-TEST-0001',
      userId: 7,
      checkoutQuoteId: 11,
      idempotencyKey: command.idempotencyKey,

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
          : new Date(
              createdAt.getTime() + 15 * 60_000,
            ),

      createdAt,

      subtotal: money(350_000),
      discountAmount: money(35_000),
      shippingFee: money(30_000),
      total: money(345_000),

      shipName: 'Test Recipient',
      shipPhone: '0901234567',
      shipAddress: '12 Nguyen Trai',
      shipWard: 'Ben Thanh',
      shipDistrict: null,
      shipProvince: 'TP.HCM',

      note: 'Test order',

      items: [
        {
          id: 201,
          orderId: 101,
          variantId: 301,
          sku: 'TEST-RED-M',
          productName: 'Test Product',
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
    } as unknown as PersistedOrder;

    const metadataResult = {
      customerName: 'Test Customer',
      imagesByVariantId: new Map([
        [
          301,
          {
            fileId: '401',
            url: 'https://cdn.example.com/red.jpg',
          },
        ],
      ]),
    };

    const validatedPlacement = {
      userId: 7,
      quoteId: 11,
    };

    // In-memory simulation of a single idempotency record.
    // It is not a real database or concurrency simulator.
    let claim: StoredClaim | null = null;

    function cloneClaim(): StoredClaim | null {
      if (!claim) {
        return null;
      }

      return {
        ...claim,
        expiresAt: new Date(claim.expiresAt),
        response:
          claim.response === null
            ? null
            : JSON.parse(
                JSON.stringify(claim.response),
              ) as Prisma.JsonValue,
      };
    }

    const tx = {
      idempotencyKey: {
        deleteMany: jest.fn().mockResolvedValue({
          count: 0,
        }),

        findUnique: jest.fn().mockImplementation(
          () => Promise.resolve(cloneClaim()),
        ),

        create: jest.fn().mockImplementation(
          (args: {
            data: {
              subjectKey: string;
              scope: string;
              key: string;
              requestHash: string | null;
              state: string;
              expiresAt: Date;
            };
          }) => {
            claim = {
              id: 1n,
              ...args.data,
              response: null,
              resourceId: null,
            };

            return Promise.resolve(cloneClaim());
          },
        ),

        updateMany: jest.fn().mockImplementation(
          (args: {
            where: {
              subjectKey: string;
              scope: string;
              key: string;
              requestHash: string;
              state: string;
            };
            data: {
              expiresAt: Date;
            };
          }) => {
            if (
              !claim ||
              claim.subjectKey !== args.where.subjectKey ||
              claim.scope !== args.where.scope ||
              claim.key !== args.where.key ||
              claim.requestHash !== args.where.requestHash ||
              claim.state !== args.where.state
            ) {
              return Promise.resolve({ count: 0 });
            }

            claim.expiresAt = args.data.expiresAt;

            return Promise.resolve({ count: 1 });
          },
        ),

        update: jest.fn().mockImplementation(
          (args: {
            where: {
              id: bigint;
            };
            data: {
              state: string;
              response: Prisma.JsonValue;
              resourceId: string;
            };
          }) => {
            if (!claim || claim.id !== args.where.id) {
              throw new Error('Missing simulated claim');
            }

            claim = {
              ...claim,
              ...args.data,
              response: JSON.parse(
                JSON.stringify(args.data.response),
              ) as Prisma.JsonValue,
            };

            return Promise.resolve(cloneClaim());
          },
        ),
      },
    };

    const client =
      tx as unknown as Prisma.TransactionClient;

    const prisma = {
      idempotencyKey: {
        findUnique: tx.idempotencyKey.findUnique,
      },

      $transaction: jest.fn().mockImplementation(
        async (
          callback: (
            transaction: Prisma.TransactionClient,
          ) => Promise<unknown>,
        ) => {
          const before = cloneClaim();

          try {
            return await callback(client);
          } catch (error) {
            // Simulate rollback of the in-memory claim.
            claim = before;
            throw error;
          }
        },
      ),
    };

    const duplicateGuard = {
      assertNotExists: jest.fn().mockImplementation(
        () => {
          sequence.push('duplicate');

          return Promise.resolve();
        },
      ),
    };

    const validation = {
      validate: jest.fn().mockImplementation(
        () => {
          sequence.push('validation');

          return Promise.resolve(validatedPlacement);
        },
      ),
    };

    const orchestration = {
      execute: jest.fn().mockImplementation(
        () => {
          sequence.push('orchestration');

          return Promise.resolve({ order });
        },
      ),
    };

    const metadata = {
      resolve: jest.fn().mockImplementation(
        () => {
          sequence.push('metadata');

          return Promise.resolve(metadataResult);
        },
      ),
    };

    const idempotency = new IdempotencyService(
      prisma as unknown as PrismaService,
    );

    const placement = new OrderPlacementApplicationService(
      idempotency,
      duplicateGuard as unknown as OrderDuplicateGuard,
      validation as unknown as OrderPlacementValidationService,
    );

    const service = new OrderCreationApplicationService(
      placement,
      orchestration as unknown as OrderCreationOrchestrationService,
      metadata as unknown as OrderCreationMetadataService,
    );

    return {
      service,
      command,
      order,
      prisma,
      tx,
      client,
      duplicateGuard,
      validation,
      validatedPlacement,
      orchestration,
      metadata,
      sequence,
      readClaim: cloneClaim,
    };
  }

  it('APP-01 creates a complete COD response', async () => {
    const s = setup();

    const result = await s.service.create(s.command);

    expect(result).toMatchObject({
      id: '101',
      customerId: '7',
      customerName: 'Test Customer',
      paymentMethod: 'COD',
      status: 'AWAITING_CONFIRMATION',
      totalAmount: 345_000,
      paymentExpiresAt: null,
    });

    expect(s.sequence).toEqual([
      'duplicate',
      'validation',
      'orchestration',
      'metadata',
    ]);
  });

  it('APP-02 creates a MoMo response awaiting payment', async () => {
    const s = setup(PaymentMethod.MOMO);

    const result = await s.service.create(s.command);

    expect(result.status).toBe('AWAITING_PAYMENT');
    expect(result.paymentMethod).toBe('MOMO');
    expect(result.paymentStatus).toBe('UNPAID');

    expect(result.paymentExpiresAt).toBe(
      s.order.paymentExpiresAt?.toISOString(),
    );
  });

  it('APP-03 forwards the original transaction client', async () => {
    const s = setup();

    await s.service.create(s.command);

    expect(s.prisma.$transaction).toHaveBeenCalledTimes(1);

    expect(s.duplicateGuard.assertNotExists)
      .toHaveBeenCalledWith(
        s.client,
        7,
        s.command.idempotencyKey,
      );

    expect(s.validation.validate).toHaveBeenCalledWith(
      s.client,
      7,
      s.command.input,
    );

    expect(s.orchestration.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        tx: s.client,
        placement: s.validatedPlacement,
      }),
    );

    expect(s.metadata.resolve).toHaveBeenCalledWith(
      s.client,
      s.order,
    );
  });

  it('APP-04 persists the JSON response and HTTP 201', async () => {
    const s = setup();

    const result = await s.service.create(s.command);

    expect(s.readClaim()).toMatchObject({
      state: 'COMPLETED',
      resourceId: '201',
      response: result,
      requestHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });

    expect(s.tx.idempotencyKey.update)
      .toHaveBeenCalledTimes(1);

    expect(
      JSON.parse(JSON.stringify(result)),
    ).toEqual(result);
  });

  it('APP-05 replays the same key and request payload', async () => {
    const s = setup();

    const original = await s.service.create(s.command);

    const replay = await s.service.create({
      ...s.command,
      input: {
        ...s.command.input,
      },
    });

    expect(replay).toEqual(original);

    expect(s.tx.idempotencyKey.create)
      .toHaveBeenCalledTimes(1);

    expect(s.tx.idempotencyKey.update)
      .toHaveBeenCalledTimes(1);
  });

  it('APP-06 rejects the same key with a changed payload', async () => {
    const s = setup();

    await s.service.create(s.command);

    await expect(
      s.service.create({
        ...s.command,
        input: {
          ...s.command.input,
          note: 'Changed order note',
        },
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(s.orchestration.execute)
      .toHaveBeenCalledTimes(1);
  });

  it('APP-07 skips all business stages during replay', async () => {
    const s = setup();

    await s.service.create(s.command);

    await s.service.create(s.command);

    expect(s.duplicateGuard.assertNotExists)
      .toHaveBeenCalledTimes(1);

    expect(s.validation.validate)
      .toHaveBeenCalledTimes(1);

    expect(s.orchestration.execute)
      .toHaveBeenCalledTimes(1);

    expect(s.metadata.resolve)
      .toHaveBeenCalledTimes(1);
  });

  it('APP-08 rejects a mismatched customer ID', async () => {
    const s = setup();

    s.order.userId = 999;

    await expect(
      s.service.create(s.command),
    ).rejects.toThrow(
      'Inconsistent order creation result.',
    );

    expect(s.metadata.resolve).not.toHaveBeenCalled();
    expect(s.readClaim()).toBeNull();
  });

  it('APP-09 rejects a mismatched checkout quote ID', async () => {
    const s = setup();

    s.order.checkoutQuoteId = 999;

    await expect(
      s.service.create(s.command),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );

    expect(s.metadata.resolve).not.toHaveBeenCalled();
    expect(s.readClaim()).toBeNull();
  });

  it('APP-10 rejects a mismatched idempotency key', async () => {
    const s = setup();

    s.order.idempotencyKey = 'unexpected-key';

    await expect(
      s.service.create(s.command),
    ).rejects.toThrow(
      'Inconsistent order creation result.',
    );

    expect(s.metadata.resolve).not.toHaveBeenCalled();
    expect(s.readClaim()).toBeNull();
  });

  it('APP-11 propagates orchestration failures', async () => {
    const s = setup();

    const error = new Error('Orchestration failed');

    s.orchestration.execute.mockRejectedValueOnce(error);

    await expect(
      s.service.create(s.command),
    ).rejects.toBe(error);

    expect(s.metadata.resolve).not.toHaveBeenCalled();
    expect(s.readClaim()).toBeNull();
  });

  it('APP-12 propagates metadata failures', async () => {
    const s = setup();

    const error = new Error('Metadata failed');

    s.metadata.resolve.mockRejectedValueOnce(error);

    await expect(
      s.service.create(s.command),
    ).rejects.toBe(error);

    expect(s.readClaim()).toBeNull();
  });

  it('APP-13 propagates real response mapper failures', async () => {
    const s = setup();

    s.order.total = new Prisma.Decimal(345_001);

    await expect(
      s.service.create(s.command),
    ).rejects.toThrow('financialTotals');

    expect(s.metadata.resolve)
      .toHaveBeenCalledTimes(1);

    expect(s.readClaim()).toBeNull();
  });

  it('APP-14 does not complete a failed request', async () => {
    const s = setup();

    s.metadata.resolve.mockRejectedValueOnce(
      new Error('Metadata failed'),
    );

    await expect(
      s.service.create(s.command),
    ).rejects.toThrow('Metadata failed');

    expect(s.tx.idempotencyKey.updateMany)
      .not.toHaveBeenCalled();

    expect(s.tx.idempotencyKey.update)
      .not.toHaveBeenCalled();

    expect(s.readClaim()).toBeNull();
  });

  it('APP-15 permits retry after simulated rollback', async () => {
    const s = setup();

    s.metadata.resolve.mockRejectedValueOnce(
      new Error('Temporary failure'),
    );

    await expect(
      s.service.create(s.command),
    ).rejects.toThrow('Temporary failure');

    expect(s.readClaim()).toBeNull();

    const result = await s.service.create(s.command);

    expect(result.id).toBe('101');

    expect(s.readClaim()).toMatchObject({
      state: 'COMPLETED',
      response: result,
    });

    expect(s.orchestration.execute)
      .toHaveBeenCalledTimes(2);

    expect(s.tx.idempotencyKey.create)
      .toHaveBeenCalledTimes(2);

    expect(s.tx.idempotencyKey.update)
      .toHaveBeenCalledTimes(1);
  });

  it('APP-16 retains the durable replay expiration', async () => {
    const s = setup();

    await s.service.create(s.command);

    expect(s.readClaim()?.expiresAt).toEqual(
      new Date(ORDER_DURABLE_REPLAY_EXPIRES_AT),
    );

    expect(s.tx.idempotencyKey.updateMany)
      .toHaveBeenCalledWith({
        where: {
          subjectKey: '7',
          scope: 'orders.create',
          key: s.command.idempotencyKey,
          requestHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          state: 'PROCESSING',
        },
        data: {
          expiresAt: new Date(
            ORDER_DURABLE_REPLAY_EXPIRES_AT,
          ),
        },
      });
  });

  it('APP-17 rejects failure to retain the durable claim', async () => {
    const s = setup();

    s.tx.idempotencyKey.updateMany
      .mockResolvedValueOnce({ count: 0 });

    await expect(
      s.service.create(s.command),
    ).rejects.toThrow(
      'Unable to retain order idempotency record.',
    );

    expect(s.tx.idempotencyKey.update)
      .not.toHaveBeenCalled();

    expect(s.readClaim()).toBeNull();
  });
});
