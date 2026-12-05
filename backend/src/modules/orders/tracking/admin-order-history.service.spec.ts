import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';

import {
  Prisma,
  StatusSource,
  type OrderStatusHistory,
} from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import { AdminOrderHistoryService } from './admin-order-history.service';

function row(
  overrides: Partial<OrderStatusHistory> = {},
): OrderStatusHistory {
  return {
    id: 3,
    orderId: 1,
    fromStatus: null,
    toStatus: 'CONFIRMED',
    source: StatusSource.ADMIN,
    actorId: 9,
    note: 'Internal note',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  };
}

describe('M06 admin order history', () => {
  const findUnique = jest.fn();
  const count = jest.fn();
  const findMany = jest.fn();

  const tx = {
    order: { findUnique },
    orderStatusHistory: { count, findMany },
  };

  const transaction = jest.fn(
    (fn: (client: typeof tx) => unknown) => fn(tx),
  );

  const service = new AdminOrderHistoryService({
    $transaction: transaction,
  } as unknown as PrismaService);

  const query = { page: 2, limit: 2 };

  beforeEach(() => {
    jest.clearAllMocks();

    findUnique.mockResolvedValue({ id: 1 });
    count.mockResolvedValue(5);
    findMany.mockResolvedValue([row()]);
  });

  it('queries any order history in one consistent snapshot', async () => {
    expect(await service.history('1', query)).toEqual({
      items: [{
        id: '3',
        orderId: '1',
        status: 'CONFIRMED',
        source: 'WEBSITE',
        occurredAt: '2026-12-01T00:00:00.000Z',
      }],
      pagination: {
        page: 2,
        limit: 2,
        total: 5,
      },
    });

    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 1 },
      select: { id: true },
    });

    expect(count).toHaveBeenCalledWith({
      where: { orderId: 1 },
    });

    expect(findMany).toHaveBeenCalledWith({
      where: { orderId: 1 },
      skip: 2,
      take: 2,
      orderBy: [
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
    });

    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  });

  it.each([
    null,
    { id: 9 },
  ])('rejects absent or inconsistent order %j', async value => {
    findUnique.mockResolvedValue(value);

    await expect(service.history('1', query))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(count).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('returns empty history for an existing order', async () => {
    count.mockResolvedValue(0);

    expect(await service.history('1', query)).toEqual({
      items: [],
      pagination: { ...query, total: 0 },
    });

    expect(findMany).not.toHaveBeenCalled();
  });

  it('avoids querying an out-of-range page', async () => {
    const pagination = {
      page: 2147483647,
      limit: 100,
    };

    expect(
      await service.history('1', pagination),
    ).toEqual({
      items: [],
      pagination: { ...pagination, total: 5 },
    });

    expect(findMany).not.toHaveBeenCalled();
  });

  it.each<[string, number, number]>([
    ['0', 1, 20],
    ['01', 1, 20],
    ['2147483648', 1, 20],
    ['1\n', 1, 20],
    ['1', 0, 20],
    ['1', 1.5, 20],
    ['1', 2147483648, 20],
    ['1', 1, 0],
    ['1', 1, 101],
    ['1', 1, 1.5],
  ])(
    'rejects invalid parameters %p %p %p',
    async (orderId, page, limit) => {
      await expect(
        service.history(orderId, { page, limit }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    StatusSource.CUSTOMER,
    StatusSource.ADMIN,
    StatusSource.SYSTEM,
    StatusSource.KIOTVIET,
  ])('maps history source %s', async source => {
    findMany.mockResolvedValue([row({ source })]);

    const result = await service.history('1', query);

    expect(result.items).toEqual([{
      id: '3',
      orderId: '1',
      status: 'CONFIRMED',
      source: source === StatusSource.KIOTVIET
        ? 'KIOTVIET'
        : 'WEBSITE',
      occurredAt: '2026-12-01T00:00:00.000Z',
    }]);
  });

  it('rejects a foreign history row', async () => {
    findMany.mockResolvedValue([
      row({ orderId: 9 }),
    ]);

    await expect(service.history('1', query))
      .rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
  });

  it('rejects an unknown order status', async () => {
    findMany.mockResolvedValue([
      row({ toStatus: 'UNKNOWN' }),
    ]);

    await expect(service.history('1', query))
      .rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
  });

  it('accepts maximum Int32 order ID', async () => {
    findUnique.mockResolvedValue({
      id: 2147483647,
    });

    findMany.mockResolvedValue([
      row({ orderId: 2147483647 }),
    ]);

    const result = await service.history(
      '2147483647',
      query,
    );

    expect(result.items[0].orderId)
      .toBe('2147483647');
  });

  it('propagates repository failure', async () => {
    const failure = new Error('Repository failure');

    findMany.mockRejectedValueOnce(failure);

    await expect(service.history('1', query))
      .rejects.toBe(failure);
  });
});
