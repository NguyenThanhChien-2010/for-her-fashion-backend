
import { InternalServerErrorException } from '@nestjs/common';

import {
  OutboxStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import {
  adminOrderListSelect,
  mapAdminOrderListItem,
  type AdminOrderListRow,
} from './admin-order-list-item.mapper';

function row(
  overrides: Partial<AdminOrderListRow> = {},
): AdminOrderListRow {
  return {
    id: 1,
    userId: 2,
    code: 'FH-1',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    total: new Prisma.Decimal(210000),
    paymentMethod: PaymentMethod.COD,
    paymentStatus: PaymentStatus.PAID,
    status: 'DELIVERED',
    version: 5,
    user: { fullName: 'Customer' },
    kiotvietLink: null,
    syncOutbox: [],
    ...overrides,
  };
}

const link = {
  kiotvietOrderId: '123',
  kiotvietCode: 'KV-1',
  lastSyncedAt: new Date('2026-12-01T01:00:00Z'),
};

describe('M06 admin order list item mapper', () => {
  it('returns exactly the twelve contract fields', () => {
    expect(mapAdminOrderListItem(row())).toEqual({
      id: '1',
      code: 'FH-1',
      customerId: '2',
      customerName: 'Customer',
      createdAt: '2026-12-01T00:00:00.000Z',
      totalAmount: 210000,
      paymentMethod: 'COD',
      paymentStatus: 'PAID',
      status: 'DELIVERED',
      syncStatus: 'PENDING',
      kiotOrderCode: null,
      version: 5,
    });
  });

  it('selects only summary fields and sync metadata', () => {
    expect(Object.keys(adminOrderListSelect).sort())
      .toEqual([
        'id',
        'code',
        'userId',
        'createdAt',
        'total',
        'paymentMethod',
        'paymentStatus',
        'status',
        'version',
        'user',
        'kiotvietLink',
        'syncOutbox',
      ].sort());
  });

  it.each([
    'AWAITING_PAYMENT',
    'AWAITING_CONFIRMATION',
    'CONFIRMED',
    'PREPARING',
    'SHIPPING',
    'DELIVERED',
    'CANCELLED',
    'DELIVERY_UNSUCCESSFUL',
  ])('preserves status %s', status => {
    expect(
      mapAdminOrderListItem(row({ status })).status,
    ).toBe(status);
  });

  it('preserves confirmed link', () => {
    expect(
      mapAdminOrderListItem(
        row({ kiotvietLink: link }),
      ),
    ).toMatchObject({
      syncStatus: 'CONFIRMED',
      kiotOrderCode: 'KV-1',
    });
  });

  it('preserves pending retry', () => {
    expect(
      mapAdminOrderListItem(
        row({
          kiotvietLink: link,
          syncOutbox: [{
            status: OutboxStatus.FAILED,
            nextRetryAt: new Date(),
          }],
        }),
      ).syncStatus,
    ).toBe('PENDING');
  });

  it('prioritizes exhausted failure', () => {
    expect(
      mapAdminOrderListItem(
        row({
          kiotvietLink: link,
          syncOutbox: [{
            status: OutboxStatus.FAILED,
            nextRetryAt: null,
          }],
        }),
      ).syncStatus,
    ).toBe('NEEDS_RECONCILIATION');
  });

  it('accepts zero VND', () => {
    expect(
      mapAdminOrderListItem(
        row({ total: new Prisma.Decimal(0) }),
      ).totalAmount,
    ).toBe(0);
  });

  it('accepts maximum stored VND', () => {
    expect(
      mapAdminOrderListItem(
        row({
          total: new Prisma.Decimal('999999999999'),
        }),
      ).totalAmount,
    ).toBe(999999999999);
  });

  it.each<Partial<AdminOrderListRow>>([
    { id: 0 },
    { userId: 0 },
    { version: 0 },
    { code: ' ' },
    { user: { fullName: '' } },
    { status: 'UNKNOWN' },
    { createdAt: new Date(NaN) },
    { total: new Prisma.Decimal(-1) },
    { total: new Prisma.Decimal('0.5') },
    { total: new Prisma.Decimal('1000000000000') },
  ])('rejects invalid summary %p', overrides => {
    expect(() =>
      mapAdminOrderListItem(row(overrides)),
    ).toThrow(InternalServerErrorException);
  });
});
