import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, PrismaTransactionClient } from '../database/prisma.service';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyService transaction options', () => {
  const rows = {
    deleteMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const tx = { idempotencyKey: rows } as unknown as PrismaTransactionClient;
  const db = { $transaction: jest.fn(), idempotencyKey: { findUnique: jest.fn() } };
  const service = new IdempotencyService(db as unknown as PrismaService);
  const operation = jest.fn(async () => ({ statusCode: 201, data: { id: '1' } }));
  const options = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };

  beforeEach(() => {
    jest.clearAllMocks();
    rows.findUnique.mockResolvedValue(null);
    rows.create.mockResolvedValue({ id: 1 });
    db.$transaction.mockImplementation(
      (fn: (client: PrismaTransactionClient) => Promise<unknown>) => fn(tx),
    );
  });

  it('preserves the four-argument legacy call and transaction argument count', async () => {
    await service.execute('s', 'k', 'legacy', operation);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function));
    expect(rows.create).toHaveBeenCalledWith({ data: expect.objectContaining({ requestHash: null }) });
  });

  it('preserves existing hashed calls without options', async () => {
    await service.execute('s', 'k', 'legacy', operation, 'hash');
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function));
    expect(rows.create).toHaveBeenCalledWith({ data: expect.objectContaining({ requestHash: 'hash' }) });
  });

  it('preserves defaults for empty options', async () => {
    await service.execute('s', 'k', 'legacy', operation, 'hash', {});
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function));
  });

  it('forwards ReadCommitted and completes the claim in the supplied transaction', async () => {
    await expect(service.execute('s', 'k', 'orders.create', operation, 'hash', options)).resolves.toEqual({ id: '1' });
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), options);
    expect(operation).toHaveBeenCalledWith(tx);
    expect(rows.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { state: 'COMPLETED', response: { id: '1' }, resourceId: '201' } });
  });

  it('replays without invoking the callback under ReadCommitted', async () => {
    rows.findUnique.mockResolvedValue({ state: 'COMPLETED', requestHash: 'hash', response: { id: '1' } });
    await expect(service.execute('s', 'k', 'orders.create', operation, 'hash', options)).resolves.toEqual({ id: '1' });
    expect(operation).not.toHaveBeenCalled();
    expect(rows.create).not.toHaveBeenCalled();
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), options);
  });

  it('preserves P2034 conflict mapping under ReadCommitted', async () => {
    db.$transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('conflict', { code: 'P2034', clientVersion: '6.19.3' }));
    await expect(service.execute('s', 'k', 'orders.create', operation, 'hash', options)).rejects.toBeInstanceOf(ConflictException);
    expect(operation).not.toHaveBeenCalled();
  });
});
