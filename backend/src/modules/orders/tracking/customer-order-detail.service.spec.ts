import { BadRequestException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Prisma, DeliveryStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { orderReadInclude } from './customer-order-list.service';
import { CustomerOrderDetailService } from './customer-order-detail.service';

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

describe('M06 customer order detail', () => {
  const findFirst = jest.fn();
  const tx = { order: { findFirst } };
  const transaction = jest.fn((fn: (client: typeof tx) => unknown) => fn(tx));
  const service = new CustomerOrderDetailService({ $transaction: transaction } as unknown as PrismaService);
  beforeEach(() => { jest.clearAllMocks(); findFirst.mockResolvedValue(row()); });

  it('scopes lookup to customer and maps snapshot', async () => {
    expect(await service.detail(2, '1')).toMatchObject({ id: '1', customerId: '2', totalAmount: 210000, version: 5,
      items: [{ productName: 'Snapshot name', image: { fileId: '9', url: '/uploads/red.jpg' } }] });
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 1, userId: 2 }, include: orderReadInclude });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  });
  it('returns not found for absent or inaccessible order', async () => {
    findFirst.mockResolvedValue(null);
    await expect(service.detail(2, '1')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('rejects a foreign row even if returned by the repository', async () => {
    findFirst.mockResolvedValue({ ...row(), userId: 3 });
    await expect(service.detail(2, '1')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('rejects a mismatched order ID', async () => {
    findFirst.mockResolvedValue({ ...row(), id: 9 });
    await expect(service.detail(2, '1')).rejects.toBeInstanceOf(NotFoundException);
  });
  it.each([0, -1, 1.5, 2147483648])('rejects invalid customer %p', async userId => {
    await expect(service.detail(userId, '1')).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each(['0', '01', '-1', '1e2', '2147483648', '1\n', ''])('rejects invalid order ID %p', async id => {
    await expect(service.detail(2, id)).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('accepts maximum Int32 ID', async () => {
    findFirst.mockResolvedValue({ ...row(), id: 2147483647, items: row().items.map(item => ({ ...item, orderId: 2147483647 })) });
    expect((await service.detail(2, '2147483647')).id).toBe('2147483647');
  });
  it('does not invent missing image metadata', async () => {
    const value = row(); value.items[0].variant.product.images = [];
    findFirst.mockResolvedValue(value);
    await expect(service.detail(2, '1')).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
