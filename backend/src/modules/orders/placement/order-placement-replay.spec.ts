import {
  ORDER_DURABLE_REPLAY_EXPIRES_AT,
} from './order-placement.constants';

import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../../common/database/prisma.service';
import { IdempotencyService } from '../../../common/services/idempotency.service';
import { OrderDuplicateGuard } from './idempotency/order-duplicate.guard';
import { buildOrderIdempotencyIdentity } from './idempotency/order-idempotency.identity';
import { OrderPlacementApplicationService } from './order-placement-application.service';
import type {
  OrderPlacementValidationService,
  ValidatedOrderPlacement,
} from './order-placement-validation.service';
import type { OrderPlacementCommand } from './order-placement.types';

describe('M06 placement replay and conflict integration (mock Prisma)', () => {
  const command: OrderPlacementCommand = {
    userId: 7,
    idempotencyKey: 'order-replay-001',
    input: { quoteId: '11', confirmedTotalAmount: 730_000, confirmed: true },
  };
  const identity = buildOrderIdempotencyIdentity(
    command.userId,
    command.idempotencyKey,
    command.input,
  );
  const result = { id: '25', status: 'AWAITING_CONFIRMATION' };
  const placement = { userId: 7, quoteId: 11 } as ValidatedOrderPlacement;
  const rows = {
    deleteMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const findOrder = jest.fn();
  const validate = jest.fn();
  const operation = jest.fn(async () => ({ statusCode: 201, data: result }));
  const tx = {
    idempotencyKey: rows,
    order: { findFirst: findOrder },
  } as unknown as Prisma.TransactionClient;
  const db = {
    $transaction: jest.fn(),
    idempotencyKey: { findUnique: jest.fn() },
  };
  let service: OrderPlacementApplicationService;

  const cached = () => ({
    state: 'COMPLETED',
    requestHash: identity.requestHash,
    response: result,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const dbError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('DB failure', {
      code,
      clientVersion: '6.19.3',
    });

  beforeEach(() => {
    jest.resetAllMocks();
    rows.deleteMany.mockResolvedValue({ count: 0 });
    rows.findUnique.mockResolvedValue(null);
    rows.create.mockResolvedValue({ id: 1 });
    rows.update.mockResolvedValue({ id: 1 });
    rows.updateMany.mockResolvedValue({ count: 1 });
    findOrder.mockResolvedValue(null);
    validate.mockResolvedValue(placement);
    operation.mockResolvedValue({ statusCode: 201, data: result });
    db.$transaction.mockImplementation(
      (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => fn(tx),
    );
    service = new OrderPlacementApplicationService(
      new IdempotencyService(db as unknown as PrismaService),
      new OrderDuplicateGuard(),
      { validate } as unknown as OrderPlacementValidationService,
    );
  });

  it('RP-01 claims, executes and completes once, then replays', async () => {
    await expect(service.execute(command, operation)).resolves.toEqual(result);
    expect(rows.create).toHaveBeenCalledWith({
      data: {
        subjectKey: identity.subjectKey,
        scope: identity.scope,
        key: identity.key,
        requestHash: identity.requestHash,
        state: 'PROCESSING',
        expiresAt: expect.any(Date) as Date,
      },
    });
    expect(findOrder).toHaveBeenCalledWith({
      where: { userId: 7, idempotencyKey: identity.key },
      select: { id: true },
    });
    expect(validate).toHaveBeenCalledWith(tx, 7, command.input);
    expect(rows.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { state: 'COMPLETED', response: result, resourceId: '201' },
    });
    rows.findUnique.mockResolvedValue(cached());
    await expect(service.execute(command, operation)).resolves.toEqual(result);
    expect(rows.create).toHaveBeenCalledTimes(1);
    expect(rows.update).toHaveBeenCalledTimes(1);
    expect(findOrder).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    for (const call of [1, 2]) {
      expect(db.$transaction).toHaveBeenNthCalledWith(
        call,
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    }
  });

  it('RP-02 replays before expired quote or duplicate order checks', async () => {
    rows.findUnique.mockResolvedValue(cached());
    findOrder.mockResolvedValue({ id: 25 });
    validate.mockRejectedValue(new ConflictException('Quote expired'));
    await expect(service.execute(command, operation)).resolves.toEqual(result);
    expect(findOrder).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
    expect(rows.create).not.toHaveBeenCalled();
    expect(rows.update).not.toHaveBeenCalled();
  });

  it.each([
    { quoteId: '12' },
    { confirmedTotalAmount: 1 },
    { confirmed: false },
    { note: '' },
  ])('RP-03 rejects changed hashed input: %j', async (change) => {
    rows.findUnique.mockResolvedValue(cached());
    await expect(
      service.execute({ ...command, input: { ...command.input, ...change } }, operation),
    ).rejects.toMatchObject({ status: 409, response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    expect(findOrder).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
    expect(rows.update).not.toHaveBeenCalled();
  });

  it('RP-04 rejects a legacy record without request hash', async () => {
    rows.findUnique.mockResolvedValue({ ...cached(), requestHash: null });
    await expect(service.execute(command, operation)).rejects.toMatchObject({
      status: 409,
      response: { code: 'IDEMPOTENCY_KEY_REUSED' },
    });
    expect(operation).not.toHaveBeenCalled();
  });

  it('RP-05 rejects an in-progress request', async () => {
    rows.findUnique.mockResolvedValue({ ...cached(), state: 'PROCESSING' });
    await expect(service.execute(command, operation)).rejects.toBeInstanceOf(ConflictException);
    expect(findOrder).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });

  it('RP-06 blocks a persisted order after expired claim deletion', async () => {
    rows.deleteMany.mockResolvedValue({ count: 1 });
    findOrder.mockResolvedValue({ id: 25 });
    await expect(service.execute(command, operation)).rejects.toMatchObject({
      status: 409,
      response: { code: 'CONFLICT' },
    });
    expect(rows.deleteMany).toHaveBeenCalledWith({
      where: {
        subjectKey: identity.subjectKey,
        scope: identity.scope,
        key: identity.key,
        expiresAt: { lte: expect.any(Date) as Date },
      },
    });
    expect(rows.create).toHaveBeenCalledTimes(1);
    expect(validate).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
    expect(rows.update).not.toHaveBeenCalled();
  });

  it('RP-07 does not complete a claim after validation fails', async () => {
    const error = new ConflictException('Quote already used');
    validate.mockRejectedValue(error);
    await expect(service.execute({ ...command, idempotencyKey: 'other-key-000001' }, operation)).rejects.toBe(error);
    expect(operation).not.toHaveBeenCalled();
    expect(rows.update).not.toHaveBeenCalled();
  });

  it('RP-08 replays a matching winner after duplicate claim', async () => {
    rows.create.mockRejectedValue(dbError('P2002'));
    db.idempotencyKey.findUnique.mockResolvedValue(cached());
    await expect(service.execute(command, operation)).resolves.toEqual(result);
    expect(db.idempotencyKey.findUnique).toHaveBeenCalledWith({
      where: { subjectKey_scope_key: { subjectKey: identity.subjectKey, scope: identity.scope, key: identity.key } },
    });
    expect(findOrder).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });

  it('RP-09 rejects a winner with a different hash', async () => {
    rows.create.mockRejectedValue(dbError('P2002'));
    db.idempotencyKey.findUnique.mockResolvedValue({ ...cached(), requestHash: 'different' });
    await expect(service.execute(command, operation)).rejects.toMatchObject({
      status: 409,
      response: { code: 'IDEMPOTENCY_KEY_REUSED' },
    });
    expect(operation).not.toHaveBeenCalled();
  });

  it('RP-10 does not misclassify a persistence P2002 as a duplicate claim', async () => {
    const error = dbError('P2002');
    operation.mockRejectedValue(error);
    await expect(service.execute(command, operation)).rejects.toBe(error);
    expect(db.idempotencyKey.findUnique).not.toHaveBeenCalled();
    expect(rows.update).not.toHaveBeenCalled();
  });

  it('RP-11 maps a transaction P2034 to conflict without retry', async () => {
    operation.mockRejectedValue(dbError('P2034'));
    await expect(service.execute(command, operation)).rejects.toBeInstanceOf(ConflictException);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(rows.update).not.toHaveBeenCalled();
  });


  describe('durable replay retention and TTL', () => {
    const day = 86_400_000;

    const initialTime = new Date(
      '2026-12-05T00:00:00.000Z',
    );

    type ClaimData = {
      subjectKey: string;
      scope: string;
      key: string;
      requestHash: string | null;
      state: string;
      expiresAt: Date;
    };

    type Claim = ClaimData & {
      id: number;
      response: typeof result | null;
      resourceId: string | null;
    };

    type ClaimIdentity = {
      subjectKey: string;
      scope: string;
      key: string;
    };

    let stored: Claim | null;

    function matchesIdentity(
      row: Claim,
      where: ClaimIdentity,
    ): boolean {
      return (
        row.subjectKey === where.subjectKey &&
        row.scope === where.scope &&
        row.key === where.key
      );
    }

    function installStore(): void {
      stored = null;

      rows.deleteMany.mockImplementation(
        async ({
          where,
        }: {
          where: ClaimIdentity & {
            expiresAt: { lte: Date };
          };
        }) => {
          if (
            stored !== null &&
            matchesIdentity(stored, where) &&
            stored.expiresAt.getTime() <=
              where.expiresAt.lte.getTime()
          ) {
            stored = null;

            return { count: 1 };
          }

          return { count: 0 };
        },
      );

      rows.findUnique.mockImplementation(
        async ({
          where,
        }: {
          where: {
            subjectKey_scope_key: ClaimIdentity;
          };
        }) => {
          if (
            stored === null ||
            !matchesIdentity(
              stored,
              where.subjectKey_scope_key,
            )
          ) {
            return null;
          }

          return { ...stored };
        },
      );

      rows.create.mockImplementation(
        async ({ data }: { data: ClaimData }) => {
          if (stored !== null) {
            throw dbError('P2002');
          }

          stored = {
            ...data,
            id: 1,
            response: null,
            resourceId: null,
          };

          return { ...stored };
        },
      );

      rows.updateMany.mockImplementation(
        async ({
          where,
          data,
        }: {
          where: ClaimIdentity & {
            requestHash: string;
            state: string;
          };
          data: { expiresAt: Date };
        }) => {
          if (
            stored === null ||
            !matchesIdentity(stored, where) ||
            stored.requestHash !== where.requestHash ||
            stored.state !== where.state
          ) {
            return { count: 0 };
          }

          stored = {
            ...stored,
            expiresAt: data.expiresAt,
          };

          return { count: 1 };
        },
      );

      rows.update.mockImplementation(
        async ({
          where,
          data,
        }: {
          where: { id: number };
          data: {
            state: string;
            response: typeof result;
            resourceId: string;
          };
        }) => {
          if (
            stored === null ||
            stored.id !== where.id
          ) {
            throw new Error('Claim not found');
          }

          stored = {
            ...stored,
            ...data,
          };

          return { ...stored };
        },
      );

      // Simulated transaction rollback for the
      // in-memory idempotency record only.
      db.$transaction.mockImplementation(
        async (
          callback: (
            client: Prisma.TransactionClient,
          ) => Promise<unknown>,
        ) => {
          const previous =
            stored === null
              ? null
              : { ...stored };

          try {
            return await callback(tx);
          } catch (error) {
            stored = previous;

            throw error;
          }
        },
      );
    }

    beforeEach(() => {
      jest.useFakeTimers();

      jest.setSystemTime(initialTime);

      installStore();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('DR-01 retains the completed claim in the same transaction', async () => {
      await expect(
        service.execute(command, operation),
      ).resolves.toEqual(result);

      expect(rows.updateMany).toHaveBeenCalledWith({
        where: {
          subjectKey: identity.subjectKey,
          scope: identity.scope,
          key: identity.key,
          requestHash: identity.requestHash,
          state: 'PROCESSING',
        },
        data: {
          expiresAt: new Date(
            ORDER_DURABLE_REPLAY_EXPIRES_AT,
          ),
        },
      });

      expect(stored).toMatchObject({
        state: 'COMPLETED',
        requestHash: identity.requestHash,
        response: result,
        resourceId: '201',
        expiresAt: new Date(
          ORDER_DURABLE_REPLAY_EXPIRES_AT,
        ),
      });

      expect(
        operation.mock.invocationCallOrder[0],
      ).toBeLessThan(
        rows.updateMany.mock.invocationCallOrder[0],
      );

      expect(
        rows.updateMany.mock.invocationCallOrder[0],
      ).toBeLessThan(
        rows.update.mock.invocationCallOrder[0],
      );
    });

    it.each([
      ['DR-02 before 24 hours', day - 1],
      ['DR-03 exactly 24 hours', day],
      ['DR-04 after 24 hours', day + 1],
      ['DR-05 after 30 days', day * 30],
    ] as const)(
      '%s replays the original response',
      async (_label, elapsed) => {
        await expect(
          service.execute(command, operation),
        ).resolves.toEqual(result);

        jest.setSystemTime(
          new Date(
            initialTime.getTime() + elapsed,
          ),
        );

        findOrder.mockResolvedValue({ id: 25 });

        validate.mockRejectedValue(
          new ConflictException('Quote expired'),
        );

        await expect(
          service.execute(command, operation),
        ).resolves.toEqual(result);

        expect(operation).toHaveBeenCalledTimes(1);
        expect(validate).toHaveBeenCalledTimes(1);
        expect(findOrder).toHaveBeenCalledTimes(1);

        expect(rows.create).toHaveBeenCalledTimes(1);
        expect(rows.updateMany).toHaveBeenCalledTimes(1);
        expect(rows.update).toHaveBeenCalledTimes(1);

        expect(stored).toMatchObject({
          state: 'COMPLETED',
          requestHash: identity.requestHash,
          response: result,
        });
      },
    );

    it.each([
      { quoteId: '12' },
      { confirmedTotalAmount: 730_001 },
      { confirmed: false },
      { note: 'Changed note' },
    ])(
      'DR-06 rejects changed payload after 30 days: %j',
      async (change) => {
        await service.execute(command, operation);

        jest.setSystemTime(
          new Date(
            initialTime.getTime() + day * 30,
          ),
        );

        await expect(
          service.execute(
            {
              ...command,
              input: {
                ...command.input,
                ...change,
              },
            },
            operation,
          ),
        ).rejects.toMatchObject({
          status: 409,
          response: {
            code: 'IDEMPOTENCY_KEY_REUSED',
          },
        });

        expect(operation).toHaveBeenCalledTimes(1);
        expect(rows.create).toHaveBeenCalledTimes(1);
        expect(rows.updateMany).toHaveBeenCalledTimes(1);
        expect(rows.update).toHaveBeenCalledTimes(1);

        expect(stored).toMatchObject({
          requestHash: identity.requestHash,
          response: result,
        });
      },
    );

    it('DR-07 never executes the order operation twice', async () => {
      await service.execute(command, operation);

      for (const elapsed of [
        day,
        day * 7,
        day * 30,
        day * 365,
      ]) {
        jest.setSystemTime(
          new Date(
            initialTime.getTime() + elapsed,
          ),
        );

        await expect(
          service.execute(command, operation),
        ).resolves.toEqual(result);
      }

      expect(operation).toHaveBeenCalledTimes(1);
      expect(rows.create).toHaveBeenCalledTimes(1);
      expect(rows.updateMany).toHaveBeenCalledTimes(1);
      expect(rows.update).toHaveBeenCalledTimes(1);

      expect(db.$transaction).toHaveBeenCalledTimes(5);
    });

    it('DR-08 rejects a missing retained claim', async () => {
      rows.updateMany.mockResolvedValueOnce({
        count: 0,
      });

      await expect(
        service.execute(command, operation),
      ).rejects.toMatchObject({
        status: 500,
      });

      expect(rows.update).not.toHaveBeenCalled();

      expect(stored).toBeNull();

      await expect(
        service.execute(command, operation),
      ).resolves.toEqual(result);

      expect(stored).toMatchObject({
        state: 'COMPLETED',
      });
    });

    it('DR-09 rolls back a failed retention update', async () => {
      const error = new Error(
        'Retention write failed',
      );

      rows.updateMany.mockRejectedValueOnce(error);

      await expect(
        service.execute(command, operation),
      ).rejects.toBe(error);

      expect(rows.update).not.toHaveBeenCalled();

      expect(stored).toBeNull();

      await expect(
        service.execute(command, operation),
      ).resolves.toEqual(result);

      expect(stored).toMatchObject({
        state: 'COMPLETED',
        response: result,
      });
    });

    it('DR-10 retries after an operation failure', async () => {
      const error = new Error(
        'Order persistence failed',
      );

      operation.mockRejectedValueOnce(error);

      await expect(
        service.execute(command, operation),
      ).rejects.toBe(error);

      expect(rows.updateMany).not.toHaveBeenCalled();
      expect(rows.update).not.toHaveBeenCalled();

      expect(stored).toBeNull();

      await expect(
        service.execute(command, operation),
      ).resolves.toEqual(result);

      expect(operation).toHaveBeenCalledTimes(2);
      expect(rows.updateMany).toHaveBeenCalledTimes(1);
      expect(rows.update).toHaveBeenCalledTimes(1);
    });

    it('DR-11 rolls back when completion storage fails', async () => {
      const error = new Error(
        'Completion storage failed',
      );

      rows.update.mockRejectedValueOnce(error);

      await expect(
        service.execute(command, operation),
      ).rejects.toBe(error);

      expect(rows.updateMany).toHaveBeenCalledTimes(1);

      expect(stored).toBeNull();

      await expect(
        service.execute(command, operation),
      ).resolves.toEqual(result);

      expect(stored).toMatchObject({
        state: 'COMPLETED',
        response: result,
        expiresAt: new Date(
          ORDER_DURABLE_REPLAY_EXPIRES_AT,
        ),
      });
    });

    it('DR-12 rejects a non-201 operation result', async () => {
      operation.mockResolvedValueOnce({
        statusCode: 200,
        data: result,
      });

      await expect(
        service.execute(command, operation),
      ).rejects.toMatchObject({
        status: 500,
      });

      expect(rows.updateMany).not.toHaveBeenCalled();
      expect(rows.update).not.toHaveBeenCalled();

      expect(stored).toBeNull();
    });
  });

});
