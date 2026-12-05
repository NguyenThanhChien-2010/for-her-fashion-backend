import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { PaymentMethod, PaymentStatus, Prisma, SyncState } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AdminOrderListService } from './admin-order-list.service';
import { buildAdminOrderWhere } from './admin-order-filters';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import { adminOrderListSelect, type AdminOrderListRow } from './mapper/admin-order-list-item.mapper';

function row(): AdminOrderListRow {
  return { id: 1, userId: 2, code: 'FH-1', createdAt: new Date('2026-12-01T00:00:00Z'),
    total: new Prisma.Decimal(210000), paymentMethod: PaymentMethod.COD,
    paymentStatus: PaymentStatus.UNPAID, status: 'AWAITING_CONFIRMATION', version: 1,
    user: { fullName: 'Customer' }, kiotvietLink: null, syncOutbox: [] };
}

function setup(total = 1, rows = [row()]) {
  const tx = { order: { count: jest.fn().mockResolvedValue(total), findMany: jest.fn().mockResolvedValue(rows) } };
  const transaction = jest.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));
  const prisma = { $transaction: transaction } as unknown as PrismaService;
  return { service: new AdminOrderListService(prisma), tx, transaction };
}

const query = (overrides: Partial<AdminOrderQueryDto> = {}) => Object.assign(new AdminOrderQueryDto(), overrides);

describe('M06 admin order list service', () => {
  it('uses the same filters for count and rows in one snapshot', async () => {
    const { service, tx, transaction } = setup(21);
    const input = query({ page: 2, limit: 20, q: 'FH', paymentMethod: PaymentMethod.COD, sort: 'OLDEST' });
    const result = await service.list(input);
    const where = buildAdminOrderWhere(input);
    expect(tx.order.count).toHaveBeenCalledWith({ where });
    expect(tx.order.findMany).toHaveBeenCalledWith({ where, skip: 20, take: 20, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: adminOrderListSelect });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    expect(result).toMatchObject({ items: [{ id: '1', totalAmount: 210000, syncStatus: 'PENDING' }], pagination: { page: 2, limit: 20, total: 21 } });
  });
  it('returns empty page without querying rows', async () => {
    const { service, tx } = setup(0, []);
    expect(await service.list(query())).toEqual({ items: [], pagination: { page: 1, limit: 20, total: 0 } });
    expect(tx.order.findMany).not.toHaveBeenCalled();
  });
  it('avoids oversized offset for a page beyond total', async () => {
    const { service, tx } = setup();
    expect((await service.list(query({ page: 2_147_483_647, limit: 100 }))).items).toEqual([]);
    expect(tx.order.findMany).not.toHaveBeenCalled();
  });
  it.each([[0, 20], [1.5, 20], [1, 0], [1, 101], [2_147_483_648, 20]])('rejects invalid pagination %s %s', async (page, limit) => {
    const { service, transaction } = setup();
    await expect(service.list(query({ page, limit }))).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects reversed dates before querying', async () => {
    const { service, transaction } = setup();
    await expect(service.list(query({ createdFrom: '2026-12-02', createdTo: '2026-12-01' }))).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('accepts matching sync projection', async () => {
    const { service } = setup();
    expect((await service.list(query({ syncStatus: SyncState.PENDING }))).items[0].syncStatus).toBe('PENDING');
  });
  it('rejects inconsistent sync projection rather than filtering after pagination', async () => {
    const { service } = setup();
    await expect(service.list(query({ syncStatus: SyncState.CONFIRMED }))).rejects.toThrow(InternalServerErrorException);
  });
  it('propagates repository failure', async () => {
    const { service, tx } = setup();
    tx.order.count.mockRejectedValueOnce(new Error('repository failed'));
    await expect(service.list(query())).rejects.toThrow('repository failed');
  });
});
