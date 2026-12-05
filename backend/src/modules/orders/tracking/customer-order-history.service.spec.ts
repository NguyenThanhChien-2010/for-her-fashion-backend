import { BadRequestException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Prisma, StatusSource, type OrderStatusHistory } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { CustomerOrderHistoryService, mapOrderHistory } from './customer-order-history.service';

function row(overrides: Partial<OrderStatusHistory> = {}): OrderStatusHistory {
  return { id: 3, orderId: 1, fromStatus: null, toStatus: 'CONFIRMED',
    source: StatusSource.ADMIN, actorId: 9, note: 'Internal note',
    createdAt: new Date('2026-12-01T00:00:00Z'), ...overrides };
}

describe('M06 customer order history', () => {
  const findFirst = jest.fn();
  const count = jest.fn();
  const findMany = jest.fn();
  const tx = { order: { findFirst }, orderStatusHistory: { count, findMany } };
  const transaction = jest.fn((fn: (client: typeof tx) => unknown) => fn(tx));
  const service = new CustomerOrderHistoryService({ $transaction: transaction } as unknown as PrismaService);
  const query = { page: 2, limit: 2 };
  beforeEach(() => {
    jest.clearAllMocks();
    findFirst.mockResolvedValue({ id: 1, userId: 2 });
    count.mockResolvedValue(5); findMany.mockResolvedValue([row()]);
  });
  it('scopes ownership, count and ordered history to one consistent snapshot', async () => {
    const where = { orderId: 1, order: { userId: 2 } };
    expect(await service.history(2, '1', query)).toEqual({ items: [{ id: '3', orderId: '1',
      status: 'CONFIRMED', source: 'WEBSITE', occurredAt: '2026-12-01T00:00:00.000Z' }],
      pagination: { page: 2, limit: 2, total: 5 } });
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 1, userId: 2 }, select: { id: true, userId: true } });
    expect(count).toHaveBeenCalledWith({ where });
    expect(findMany).toHaveBeenCalledWith({ where, skip: 2, take: 2, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  });
  it.each([null, { id: 1, userId: 99 }, { id: 9, userId: 2 }])('rejects absent or inconsistent ownership %j', async value => {
    findFirst.mockResolvedValue(value);
    await expect(service.history(2, '1', query)).rejects.toBeInstanceOf(NotFoundException);
    expect(count).not.toHaveBeenCalled(); expect(findMany).not.toHaveBeenCalled();
  });
  it('returns empty history for an owned order', async () => {
    count.mockResolvedValue(0);
    expect(await service.history(2, '1', query)).toEqual({ items: [], pagination: { ...query, total: 0 } });
    expect(findMany).not.toHaveBeenCalled();
  });
  it('avoids oversized offset for an out-of-range page', async () => {
    expect(await service.history(2, '1', { page: 2147483647, limit: 100 })).toEqual({ items: [], pagination: { page: 2147483647, limit: 100, total: 5 } });
    expect(findMany).not.toHaveBeenCalled();
  });
  it.each<[number, string, number, number]>([[0, '1', 1, 20], [2, '01', 1, 20], [2, '2147483648', 1, 20], [2, '1', 0, 20], [2, '1', 1, 101], [2, '1', 1.5, 20]])('rejects invalid parameters %s %s %s %s', async (userId, orderId, page, limit) => {
    await expect(service.history(userId, orderId, { page, limit })).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([StatusSource.CUSTOMER, StatusSource.ADMIN, StatusSource.SYSTEM, StatusSource.KIOTVIET])('maps source %s without internal notes', source => {
    expect(mapOrderHistory(row({ source }), 1)).toEqual({ id: '3', orderId: '1', status: 'CONFIRMED',
      source: source === StatusSource.KIOTVIET ? 'KIOTVIET' : 'WEBSITE', occurredAt: '2026-12-01T00:00:00.000Z' });
  });
  it.each(['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'DELIVERY_UNSUCCESSFUL'])('preserves status %s', toStatus => {
    expect(mapOrderHistory(row({ toStatus }), 1).status).toBe(toStatus);
  });
  it.each([{ orderId: 9 }, { id: 0 }, { toStatus: 'UNKNOWN' }, { createdAt: new Date(NaN) }])('rejects inconsistent history %j', overrides => {
    expect(() => mapOrderHistory(row(overrides), 1)).toThrow(InternalServerErrorException);
  });
  it('rejects a foreign history row returned by repository', async () => {
    findMany.mockResolvedValue([row({ orderId: 9 })]);
    await expect(service.history(2, '1', query)).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
