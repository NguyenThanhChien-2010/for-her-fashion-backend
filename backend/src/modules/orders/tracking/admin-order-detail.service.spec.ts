import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';

import {
  DeliveryStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import { orderReadInclude } from './customer-order-list.service';
import { AdminOrderDetailService } from './admin-order-detail.service';

type Row = Prisma.OrderGetPayload<{
  include: typeof orderReadInclude;
}>;

const money = (value: number) => new Prisma.Decimal(value);

function row(): Row {
  return {
    id: 1,
    userId: 2,
    code: 'FH-1',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    status: 'DELIVERED',
    deliveryStatus: DeliveryStatus.DELIVERED,
    paymentMethod: PaymentMethod.COD,
    paymentStatus: PaymentStatus.PAID,
    shipName: 'Recipient',
    shipPhone: '0901234567',
    shipAddress: '12 Street',
    shipWard: null,
    shipDistrict: null,
    shipProvince: 'Province',
    subtotal: money(200000),
    discountAmount: money(20000),
    shippingFee: money(30000),
    total: money(210000),
    paymentExpiresAt: null,
    version: 5,
    note: null,
    user: { fullName: 'Customer' },
    kiotvietLink: null,
    syncOutbox: [],
    items: [{
      id: 3,
      orderId: 1,
      variantId: 4,
      sku: 'SKU-1',
      productName: 'Snapshot name',
      colorName: 'Red',
      sizeCode: 'M',
      quantity: 2,
      unitPrice: money(100000),
      lineTotal: money(200000),
      discountAmount: money(20000),
      netAmount: money(180000),
      variant: {
        colorId: 7,
        product: {
          images: [{
            fileId: 9,
            colorId: 7,
            sortOrder: 1,
            file: { storageKey: 'red.jpg' },
          }],
        },
      },
    }],
  } as unknown as Row;
}

describe('M06 admin order detail', () => {
  const findUnique = jest.fn();

  const tx = {
    order: { findUnique },
  };

  const transaction = jest.fn(
    (fn: (client: typeof tx) => unknown) => fn(tx),
  );

  const service = new AdminOrderDetailService({
    $transaction: transaction,
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    findUnique.mockResolvedValue(row());
  });

  it('queries by order ID and maps the snapshot', async () => {
    expect(await service.detail('1')).toMatchObject({
      id: '1',
      customerId: '2',
      totalAmount: 210000,
      status: 'DELIVERED',
      version: 5,
      items: [{
        productName: 'Snapshot name',
        image: {
          fileId: '9',
          url: '/uploads/red.jpg',
        },
      }],
    });

    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 1 },
      include: orderReadInclude,
    });

    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'RepeatableRead' },
    );
  });

  it('supports reading an order of another customer', async () => {
    findUnique.mockResolvedValue({
      ...row(),
      userId: 99,
      user: { fullName: 'Another customer' },
    });

    expect(await service.detail('1')).toMatchObject({
      id: '1',
      customerId: '99',
      customerName: 'Another customer',
    });
  });

  it('returns not found for an absent order', async () => {
    findUnique.mockResolvedValue(null);

    await expect(service.detail('1')).rejects
      .toBeInstanceOf(NotFoundException);
  });

  it('rejects a mismatched repository order ID', async () => {
    findUnique.mockResolvedValue({
      ...row(),
      id: 9,
    });

    await expect(service.detail('1')).rejects
      .toBeInstanceOf(NotFoundException);
  });

  it.each([
    '0',
    '01',
    '-1',
    '1e2',
    '1.5',
    '2147483648',
    '1\n',
    '',
  ])('rejects invalid order ID %p', async id => {
    await expect(service.detail(id)).rejects
      .toBeInstanceOf(BadRequestException);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('accepts maximum Int32 ID', async () => {
    const value = row();

    findUnique.mockResolvedValue({
      ...value,
      id: 2147483647,
      items: value.items.map(item => ({
        ...item,
        orderId: 2147483647,
      })),
    });

    expect((await service.detail('2147483647')).id)
      .toBe('2147483647');
  });

  it('does not invent missing image metadata', async () => {
    const value = row();

    value.items[0].variant.product.images = [];

    findUnique.mockResolvedValue(value);

    await expect(service.detail('1')).rejects
      .toBeInstanceOf(InternalServerErrorException);
  });

  it('propagates repository failures', async () => {
    const failure = new Error('Repository failure');

    findUnique.mockRejectedValueOnce(failure);

    await expect(service.detail('1')).rejects.toBe(failure);
  });
});
