import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { OutboxStatus, Prisma, SyncState, DeliveryStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { CustomerOrderListService, orderReadInclude, resolveOrderSyncStatus } from './customer-order-list.service';

type Row = Prisma.OrderGetPayload<{ include: typeof orderReadInclude }>;
const money = (n: number) => new Prisma.Decimal(n);
function row(): Row {
  return {
    id: 1, userId: 2, code: 'FH-1', createdAt: new Date('2026-12-01T00:00:00Z'),
    status: 'DELIVERED', deliveryStatus: DeliveryStatus.DELIVERED,
    paymentMethod: PaymentMethod.COD, paymentStatus: PaymentStatus.PAID,
    shipName: 'Recipient', shipPhone: '0901234567', shipAddress: '12 Street',
    shipWard: null, shipDistrict: null, shipProvince: 'Province',
    subtotal: money(200000), discountAmount: money(20000), shippingFee: money(30000),
    total: money(210000), paymentExpiresAt: null, version: 5, note: null,
    user: { fullName: 'Customer' }, kiotvietLink: null, syncOutbox: [],
    items: [{ id: 3, orderId: 1, variantId: 4, sku: 'SKU-1', productName: 'Snapshot name',
      colorName: 'Red', sizeCode: 'M', quantity: 2, unitPrice: money(100000),
      lineTotal: money(200000), discountAmount: money(20000), netAmount: money(180000),
      variant: { colorId: 7, product: { images: [
        { fileId: 8, colorId: null, sortOrder: 0, file: { storageKey: 'general.jpg' } },
        { fileId: 9, colorId: 7, sortOrder: 1, file: { storageKey: 'red.jpg' } },
      ] } } }],
  } as unknown as Row;
}

describe('M06 customer order list', () => {
  const count = jest.fn();
  const findMany = jest.fn();
  const tx = { order: { count, findMany } };
  const transaction = jest.fn((fn: (client: typeof tx) => unknown) => fn(tx));
  const service = new CustomerOrderListService({ $transaction: transaction } as unknown as PrismaService);
  beforeEach(() => { jest.clearAllMocks(); count.mockResolvedValue(21); findMany.mockResolvedValue([row()]); });

  it('scopes count and rows to customer and uses a consistent snapshot', async () => {
    const result = await service.list(2, { page: 2, limit: 20 });
    expect(count).toHaveBeenCalledWith({ where: { userId: 2 } });
    expect(findMany).toHaveBeenCalledWith({ where: { userId: 2 }, skip: 20, take: 20,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: orderReadInclude });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 21 });
    expect(result.items[0]).toMatchObject({ id: '1', customerId: '2', totalAmount: 210000, version: 5,
      items: [{ productName: 'Snapshot name', image: { fileId: '9', url: '/uploads/red.jpg' } }] });
  });
  it('returns empty page without querying rows', async () => {
    count.mockResolvedValue(0);
    expect(await service.list(2, { page: 1, limit: 20 })).toEqual({ items: [], pagination: { page: 1, limit: 20, total: 0 } });
    expect(findMany).not.toHaveBeenCalled();
  });
  it('avoids an oversized offset when page is beyond total', async () => {
    expect((await service.list(2, { page: 2147483647, limit: 100 })).items).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
  it.each([[0, 1, 20], [2, 0, 20], [2, 1, 101], [2, 1.5, 20]])('rejects invalid arguments %p %p %p', async (userId, page, limit) => {
    await expect(service.list(userId, { page, limit })).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects a row belonging to another customer', async () => {
    findMany.mockResolvedValue([{ ...row(), userId: 3 }]);
    await expect(service.list(2, { page: 1, limit: 20 })).rejects.toBeInstanceOf(InternalServerErrorException);
  });
  it('uses general image only when exact color is absent', async () => {
    const value = row(); value.items[0].variant.colorId = 99;
    findMany.mockResolvedValue([value]);
    expect((await service.list(2, { page: 1, limit: 20 })).items[0].items[0].image.fileId).toBe('8');
  });
  it('rejects missing image metadata', async () => {
    const value = row(); value.items[0].variant.product.images = [];
    findMany.mockResolvedValue([value]);
    await expect(service.list(2, { page: 1, limit: 20 })).rejects.toBeInstanceOf(InternalServerErrorException);
  });
  it('projects no link and no job as pending', () => {
    expect(resolveOrderSyncStatus(row())).toBe(SyncState.PENDING);
  });
  it('projects confirmed link when no unfinished jobs remain', () => {
    expect(resolveOrderSyncStatus({ kiotvietLink: { kiotvietOrderId: '1', kiotvietCode: 'KV1', lastSyncedAt: new Date() }, syncOutbox: [] })).toBe(SyncState.CONFIRMED);
  });
  it('projects exhausted failure as reconciliation', () => {
    expect(resolveOrderSyncStatus({ kiotvietLink: null, syncOutbox: [{ status: OutboxStatus.FAILED, nextRetryAt: null }] })).toBe(SyncState.NEEDS_RECONCILIATION);
  });
  it('projects retryable failure as pending', () => {
    expect(resolveOrderSyncStatus({ kiotvietLink: null, syncOutbox: [{ status: OutboxStatus.FAILED, nextRetryAt: new Date() }] })).toBe(SyncState.PENDING);
  });
  it('projects completed job without link as reconciliation', () => {
    expect(resolveOrderSyncStatus({ kiotvietLink: null, syncOutbox: [{ status: OutboxStatus.DONE, nextRetryAt: null }] })).toBe(SyncState.NEEDS_RECONCILIATION);
  });
});
