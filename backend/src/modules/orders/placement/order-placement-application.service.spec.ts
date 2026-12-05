import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { Prisma } from '@prisma/client';

import type {
  IdempotencyService,
} from '../../../common/services/idempotency.service';

import type {
  OrderDuplicateGuard,
} from './idempotency/order-duplicate.guard';

import {
  buildOrderIdempotencyIdentity,
} from './idempotency/order-idempotency.identity';

import {
  OrderPlacementApplicationService,
} from './order-placement-application.service';

import type {
  OrderPlacementOperation,
} from './order-placement-application.service';

import type {
  OrderPlacementValidationService,
  ValidatedOrderPlacement,
} from './order-placement-validation.service';

import type {
  OrderPlacementCommand,
} from './order-placement.types';

type TestResult = {
  id: string;
  status: string;
};

describe('M06 OrderPlacementApplicationService', () => {
  let service: OrderPlacementApplicationService;
  let command: OrderPlacementCommand;

  const retainClaim = jest.fn();

  const tx = {
    idempotencyKey: {
      updateMany: retainClaim,
    },
  } as unknown as Prisma.TransactionClient;

  const placement = {
    userId: 7,
    quoteId: 11,
    contextId: 9,
  } as ValidatedOrderPlacement;

  const result: TestResult = {
    id: '25',
    status: 'AWAITING_CONFIRMATION',
  };

  type Callback = (
    client: Prisma.TransactionClient,
  ) => Promise<{
    statusCode: number;
    data: TestResult;
  }>;

  const execute = jest.fn();

  const assertNotExists = jest.fn();

  const validate = jest.fn();

  const operation = jest.fn<
    ReturnType<OrderPlacementOperation<TestResult>>,
    Parameters<OrderPlacementOperation<TestResult>>
  >();

  beforeEach(() => {
    jest.resetAllMocks();

    retainClaim.mockResolvedValue({ count: 1 });

    command = {
      userId: 7,
      idempotencyKey: 'order-create-001',
      input: {
        quoteId: '11',
        confirmedTotalAmount: 730_000,
        confirmed: true,
      },
    };

    execute.mockImplementation(
      async (
        _subjectKey: string,
        _key: string,
        _scope: string,
        callback: Callback,
      ) => {
        const response = await callback(tx);

        return response.data;
      },
    );

    assertNotExists.mockResolvedValue(undefined);

    validate.mockResolvedValue(placement);

    operation.mockResolvedValue({
      statusCode: 201,
      data: result,
    });

    service = new OrderPlacementApplicationService(
      { execute } as unknown as IdempotencyService,

      { assertNotExists } as unknown as OrderDuplicateGuard,

      { validate } as unknown as OrderPlacementValidationService,
    );
  });

  it('APP-01 delegates transaction ownership to Common Idempotency', async () => {
    const identity = buildOrderIdempotencyIdentity(
      command.userId,
      command.idempotencyKey,
      command.input,
    );

    await expect(
      service.execute(command, operation),
    ).resolves.toEqual(result);

    expect(execute).toHaveBeenCalledTimes(1);

    expect(execute).toHaveBeenCalledWith(
      identity.subjectKey,
      identity.key,
      identity.scope,
      expect.any(Function),
      identity.requestHash,
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  });

  it('APP-02 uses the same transaction client for all stages', async () => {
    await service.execute(command, operation);

    expect(assertNotExists).toHaveBeenCalledWith(
      tx,
      7,
      'order-create-001',
    );

    expect(validate).toHaveBeenCalledWith(
      tx,
      7,
      command.input,
    );

    const context = operation.mock.calls[0][0];

    expect(context.tx).toBe(tx);

    expect(context.placement).toBe(placement);

    expect(context.identity.key).toBe(
      command.idempotencyKey,
    );
  });

  it('APP-03 runs guard before validation and operation', async () => {
    const sequence: string[] = [];

    assertNotExists.mockImplementation(() => {
      sequence.push('guard');
      return Promise.resolve();
    });

    validate.mockImplementation(() => {
      sequence.push('validation');
      return Promise.resolve(placement);
    });

    operation.mockImplementation(() => {
      sequence.push('operation');

      return Promise.resolve({
        statusCode: 201,
        data: result,
      });
    });

    await service.execute(command, operation);

    expect(sequence).toEqual([
      'guard',
      'validation',
      'operation',
    ]);
  });

  it('APP-04 returns replay without running business stages', async () => {
    execute.mockResolvedValue(result);

    await expect(
      service.execute(command, operation),
    ).resolves.toEqual(result);

    expect(assertNotExists).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });

  it('APP-05 stops after persistent duplicate conflict', async () => {
    const error = new ConflictException('Duplicate order');

    assertNotExists.mockRejectedValue(error);

    await expect(
      service.execute(command, operation),
    ).rejects.toBe(error);

    expect(validate).not.toHaveBeenCalled();

    expect(operation).not.toHaveBeenCalled();
  });

  it('APP-06 stops after placement validation failure', async () => {
    const error = new ConflictException('Quote expired');

    validate.mockRejectedValue(error);

    await expect(
      service.execute(command, operation),
    ).rejects.toBe(error);

    expect(assertNotExists).toHaveBeenCalledTimes(1);

    expect(operation).not.toHaveBeenCalled();
  });

  it('APP-07 propagates operation failure without retry', async () => {
    const error = new Error('Persistence failed');

    operation.mockRejectedValue(error);

    await expect(
      service.execute(command, operation),
    ).rejects.toBe(error);

    expect(operation).toHaveBeenCalledTimes(1);

    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('APP-08 propagates Common Idempotency conflict', async () => {
    const error = new ConflictException({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });

    execute.mockRejectedValue(error);

    await expect(
      service.execute(command, operation),
    ).rejects.toBe(error);

    expect(assertNotExists).not.toHaveBeenCalled();

    expect(validate).not.toHaveBeenCalled();

    expect(operation).not.toHaveBeenCalled();
  });

  it('APP-09 rejects invalid key before opening transaction', async () => {
    command.idempotencyKey = 'invalid key';

    await expect(
      service.execute(command, operation),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(execute).not.toHaveBeenCalled();
  });

  it('APP-10 rejects invalid customer before opening transaction', async () => {
    command.userId = 0;

    await expect(
      service.execute(command, operation),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(execute).not.toHaveBeenCalled();
  });

  it('APP-11 preserves omitted note', async () => {
    await service.execute(command, operation);

    const context = operation.mock.calls[0][0];

    expect(context.input).not.toHaveProperty('note');

    expect(context.identity.request.note).toBeNull();
  });

  it.each(['', '  Please call first.  '])(
    'APP-12 preserves explicit note: %s',
    async (note) => {
      command.input = {
        ...command.input,
        note,
      };

      await service.execute(command, operation);

      const context = operation.mock.calls[0][0];

      expect(context.input.note).toBe(note);

      expect(context.identity.request.note).toBe(note);
    },
  );

  it('APP-13 preserves the hashed input during async execution', async () => {
    execute.mockImplementation(
      async (
        _subjectKey: string,
        _key: string,
        _scope: string,
        callback: Callback,
      ) => {
        command.userId = 99;

        command.input = {
          ...command.input,
          quoteId: '999',
          confirmedTotalAmount: 1,
        };

        return (await callback(tx)).data;
      },
    );

    await service.execute(command, operation);

    expect(validate).toHaveBeenCalledWith(
      tx,
      7,
      {
        quoteId: '11',
        confirmedTotalAmount: 730_000,
        confirmed: true,
      },
    );

    const context = operation.mock.calls[0][0];

    expect(Object.isFrozen(context.input)).toBe(true);

    expect(Object.isFrozen(context.identity)).toBe(true);

    expect(Object.isFrozen(context.identity.request)).toBe(true);
  });

  it('APP-14 passes operation status and response to Common Idempotency', async () => {
    execute.mockImplementation(
      async (
        _subjectKey: string,
        _key: string,
        _scope: string,
        callback: Callback,
      ) => {
        const response = await callback(tx);

        expect(response).toEqual({
          statusCode: 201,
          data: result,
        });

        return response.data;
      },
    );

    await expect(
      service.execute(command, operation),
    ).resolves.toEqual(result);
  });
});
