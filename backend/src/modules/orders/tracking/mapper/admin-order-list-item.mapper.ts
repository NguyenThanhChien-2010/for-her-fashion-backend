
import { InternalServerErrorException } from '@nestjs/common';
import { PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';

import {
  orderReadInclude,
  resolveOrderSyncStatus,
} from '../customer-order-list.service';

export const adminOrderListSelect = {
  id: true,
  code: true,
  userId: true,
  createdAt: true,
  total: true,
  paymentMethod: true,
  paymentStatus: true,
  status: true,
  version: true,
  user: orderReadInclude.user,
  kiotvietLink: orderReadInclude.kiotvietLink,
  syncOutbox: orderReadInclude.syncOutbox,
} satisfies Prisma.OrderSelect;

export type AdminOrderListRow = Prisma.OrderGetPayload<{
  select: typeof adminOrderListSelect;
}>;

const statuses = new Set([
  'AWAITING_PAYMENT',
  'AWAITING_CONFIRMATION',
  'CONFIRMED',
  'PREPARING',
  'SHIPPING',
  'DELIVERED',
  'CANCELLED',
  'DELIVERY_UNSUCCESSFUL',
]);

function invalid(field: string): never {
  throw new InternalServerErrorException(
    `Inconsistent admin order list item: ${field}.`,
  );
}

function positiveInt(
  value: number,
  field: string,
): number {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > 2_147_483_647
  ) {
    return invalid(field);
  }

  return value;
}

function text(value: string, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    return invalid(field);
  }

  return value;
}

export function mapAdminOrderListItem(
  row: Readonly<AdminOrderListRow>,
) {
  if (
    !statuses.has(row.status) ||
    !Object.values(PaymentMethod).includes(row.paymentMethod) ||
    !Object.values(PaymentStatus).includes(row.paymentStatus)
  ) {
    return invalid('state');
  }

  if (
    !(row.createdAt instanceof Date) ||
    !Number.isFinite(row.createdAt.getTime())
  ) {
    return invalid('createdAt');
  }

  if (
    !row.total.isFinite() ||
    !row.total.isInteger() ||
    row.total.isNegative() ||
    row.total.gt(999_999_999_999)
  ) {
    return invalid('total');
  }

  const totalAmount = row.total.toNumber();

  if (!Number.isSafeInteger(totalAmount)) {
    return invalid('total');
  }

  const kiotOrderCode =
    row.kiotvietLink?.kiotvietCode ?? null;

  if (kiotOrderCode !== null) {
    text(kiotOrderCode, 'kiotOrderCode');
  }

  return {
    id: String(positiveInt(row.id, 'id')),
    code: text(row.code, 'code'),
    customerId: String(
      positiveInt(row.userId, 'customerId'),
    ),
    customerName: text(
      row.user.fullName,
      'customerName',
    ),
    createdAt: row.createdAt.toISOString(),
    totalAmount,
    paymentMethod: row.paymentMethod,
    paymentStatus: row.paymentStatus,
    status: row.status,
    syncStatus: resolveOrderSyncStatus(row),
    kiotOrderCode,
    version: positiveInt(row.version, 'version'),
  } satisfies Prisma.JsonObject;
}
