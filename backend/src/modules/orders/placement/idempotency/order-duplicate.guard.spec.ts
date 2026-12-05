import { ConflictException } from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import { OrderDuplicateGuard } from './order-duplicate.guard';

describe('M06 OrderDuplicateGuard', () => {
  let guard: OrderDuplicateGuard;

  const findFirst = jest.fn();
  const createOrder = jest.fn();
  const updateOrder = jest.fn();
  const deleteOrder = jest.fn();
  const findQuote = jest.fn();
  const findIdempotency = jest.fn();
  const updateInventory = jest.fn();
  const createBirthdayUsage = jest.fn();
  const createOutbox = jest.fn();

  const tx = {
    order: {
      findFirst,
      create: createOrder,
      update: updateOrder,
      delete: deleteOrder,
    },
    checkoutQuote: {
      findFirst: findQuote,
    },
    idempotencyKey: {
      findUnique: findIdempotency,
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
  const key = 'order-create-001';

  beforeEach(() => {
    jest.resetAllMocks();

    guard = new OrderDuplicateGuard();

    findFirst.mockResolvedValue(null);
  });

  afterEach(() => {
    expect(createOrder).not.toHaveBeenCalled();
    expect(updateOrder).not.toHaveBeenCalled();
    expect(deleteOrder).not.toHaveBeenCalled();
    expect(findQuote).not.toHaveBeenCalled();
    expect(findIdempotency).not.toHaveBeenCalled();
    expect(updateInventory).not.toHaveBeenCalled();
    expect(createBirthdayUsage).not.toHaveBeenCalled();
    expect(createOutbox).not.toHaveBeenCalled();
  });

  it('DG-01 allows a key without a persisted order', async () => {
    await expect(
      guard.assertNotExists(tx, userId, key),
    ).resolves.toBeUndefined();

    expect(findFirst).toHaveBeenCalledTimes(1);
  });

  it('DG-02 scopes lookup to customer and key', async () => {
    await guard.assertNotExists(tx, userId, key);

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        userId,
        idempotencyKey: key,
      },
      select: {
        id: true,
      },
    });
  });

  it('DG-03 rejects an existing persisted order', async () => {
    findFirst.mockResolvedValue({
      id: 25,
    });

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('DG-04 blocks a persisted order independently of TTL', async () => {
    findFirst.mockResolvedValue({
      id: 25,
    });

    findIdempotency.mockResolvedValue(null);

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).rejects.toMatchObject({
      status: 409,
    });

    expect(findIdempotency).not.toHaveBeenCalled();
  });

  it('DG-05 returns a standard conflict without order data', async () => {
    findFirst.mockResolvedValue({
      id: 987654,
    });

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).rejects.toMatchObject({
      status: 409,
      response: {
        code: 'CONFLICT',
        message:
          'Yêu cầu đặt hàng này đã được sử dụng để tạo đơn hàng.',
        details: [],
      },
    });
  });

  it('DG-06 keeps customer identities isolated', async () => {
    findFirst
      .mockResolvedValueOnce({ id: 25 })
      .mockResolvedValueOnce(null);

    await expect(
      guard.assertNotExists(tx, 7, key),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      guard.assertNotExists(tx, 8, key),
    ).resolves.toBeUndefined();

    expect(findFirst).toHaveBeenNthCalledWith(1, {
      where: {
        userId: 7,
        idempotencyKey: key,
      },
      select: {
        id: true,
      },
    });

    expect(findFirst).toHaveBeenNthCalledWith(2, {
      where: {
        userId: 8,
        idempotencyKey: key,
      },
      select: {
        id: true,
      },
    });
  });

  it('DG-07 does not block a different unused key', async () => {
    findFirst
      .mockResolvedValueOnce({ id: 25 })
      .mockResolvedValueOnce(null);

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      guard.assertNotExists(tx, userId, 'order-create-002'),
    ).resolves.toBeUndefined();
  });

  it.each([
    'Order-AbC-123',
    'order-abc-123',
    'A'.repeat(128),
    'order:2026/001',
  ])('DG-08 preserves the validated key: %s', async (inputKey) => {
    await guard.assertNotExists(tx, userId, inputKey);

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        userId,
        idempotencyKey: inputKey,
      },
      select: {
        id: true,
      },
    });
  });

  it('DG-09 propagates database errors without remapping', async () => {
    const error = new Error('Database read failed');

    findFirst.mockRejectedValue(error);

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).rejects.toBe(error);
  });

  it('DG-10 does not cache a previous successful pre-check', async () => {
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 25 });

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).resolves.toBeUndefined();

    await expect(
      guard.assertNotExists(tx, userId, key),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(findFirst).toHaveBeenCalledTimes(2);
  });
});
