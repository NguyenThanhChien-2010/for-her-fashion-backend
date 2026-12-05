import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, PrismaTransactionClient } from '../database/prisma.service';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyService order raw-query deadlock', () => {
  const rows = {
    deleteMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const tx = { idempotencyKey: rows } as unknown as PrismaTransactionClient;
  const db = { $transaction: jest.fn(), idempotencyKey: { findUnique: jest.fn() } };
  const service = new IdempotencyService(db as unknown as PrismaService);
  const operation = jest.fn<Promise<{ statusCode: number; data: { id: string } }>, [PrismaTransactionClient]>();
  const options = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };

  const rawError = (code?: string | number) => new Prisma.PrismaClientKnownRequestError('raw query failed', {
    code: 'P2010',
    clientVersion: '6.19.3',
    ...(code === undefined ? {} : { meta: { code } }),
  });

  beforeEach(() => {
    jest.resetAllMocks();
    rows.findUnique.mockResolvedValue(null);
    rows.create.mockResolvedValue({ id: 1 });
    db.$transaction.mockImplementation(
      (fn: (client: PrismaTransactionClient) => Promise<unknown>) => fn(tx),
    );
  });

  it.each(['1213', 1213])('maps native deadlock %s after claim to conflict without retry', async (code) => {
    operation.mockRejectedValue(rawError(code));
    const result = service.execute('s', 'k', 'orders.create', operation, 'hash', options);
    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(result).rejects.toMatchObject({ message: 'Concurrent request; retry with the same key' });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), options);
    expect(rows.create).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(rows.update).not.toHaveBeenCalled();
  });

  it.each(['1205', '1062', '1064', undefined])('preserves unrelated raw error %s', async (code) => {
    const error = rawError(code);
    operation.mockRejectedValue(error);
    await expect(service.execute('s', 'k', 'orders.create', operation, 'hash', options)).rejects.toBe(error);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(rows.update).not.toHaveBeenCalled();
  });

  it('preserves legacy scope deadlock behavior', async () => {
    const error = rawError('1213');
    operation.mockRejectedValue(error);
    await expect(service.execute('s', 'k', 'legacy', operation)).rejects.toBe(error);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function));
  });

  it('does not classify a plain object as a Prisma deadlock', async () => {
    const error = { code: 'P2010', meta: { code: '1213' } };
    operation.mockRejectedValue(error);
    await expect(service.execute('s', 'k', 'orders.create', operation, 'hash', options)).rejects.toBe(error);
  });
});
