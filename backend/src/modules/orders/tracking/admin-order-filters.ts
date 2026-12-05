import { BadRequestException } from '@nestjs/common';
import { OutboxStatus, Prisma, SyncState, SyncType } from '@prisma/client';
import type { AdminOrderQueryDto } from './dto/admin-order-query.dto';

const relevant: Prisma.SyncOutboxWhereInput = {
  type: { in: [SyncType.PUSH_ORDER, SyncType.SYNC_STATUS] },
};
const exhausted: Prisma.SyncOutboxWhereInput = {
  ...relevant, status: OutboxStatus.FAILED, nextRetryAt: null,
};
const unfinished: Prisma.SyncOutboxWhereInput = {
  ...relevant, status: { not: OutboxStatus.DONE },
};

// Explicit null checks avoid SQL three-valued logic when negating a link.
export function orderSyncWhere(state: SyncState): Prisma.OrderWhereInput {
  const validLink: Prisma.OrderWhereInput = {
    kiotvietLink: { is: { AND: [
      { kiotvietOrderId: { not: null } }, { kiotvietOrderId: { not: '' } },
      { kiotvietCode: { not: null } }, { kiotvietCode: { not: '' } },
      { lastSyncedAt: { not: null } },
    ] } },
  };
  const invalidLink: Prisma.OrderWhereInput = { kiotvietLink: { is: { OR: [
    { kiotvietOrderId: null }, { kiotvietOrderId: '' },
    { kiotvietCode: null }, { kiotvietCode: '' }, { lastSyncedAt: null },
  ] } } };
  const absentLink: Prisma.OrderWhereInput = { kiotvietLink: { is: null } };
  const noUnfinished: Prisma.OrderWhereInput = { syncOutbox: { none: unfinished } };
  switch (state) {
    case SyncState.CONFIRMED:
      return { AND: [noUnfinished, validLink] };
    case SyncState.PENDING:
      return { AND: [
        { syncOutbox: { none: exhausted } },
        { OR: [{ syncOutbox: { some: unfinished } },
          { AND: [absentLink, { syncOutbox: { none: relevant } }] }] },
      ] };
    case SyncState.NEEDS_RECONCILIATION:
      return { OR: [
        { syncOutbox: { some: exhausted } },
        { AND: [noUnfinished, { OR: [invalidLink,
          { AND: [absentLink, { syncOutbox: { some: relevant } }] },
        ] }] },
      ] };
    default:
      throw new BadRequestException('Invalid order sync status.');
  }
}

// Business dates use contemporary Vietnam time (UTC+07:00).
function localMidnight(value: string): Date {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$(?![\s\S])/.test(value) || Number(value.slice(0, 4)) < 1000) {
    throw new BadRequestException('Invalid order date.');
  }
  const calendar = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Invalid order date.');
  }
  return new Date(calendar.getTime() - 7 * 60 * 60 * 1000);
}

export function buildAdminOrderWhere(query: Readonly<AdminOrderQueryDto>): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [];
  if (query.q !== undefined) {
    const contains = query.q.replace(/[\\%_]/g, '\\$&');
    and.push({ OR: [{ code: { contains } }, { user: { is: { fullName: { contains } } } }] });
  }
  if (query.status !== undefined) and.push({ status: query.status });
  if (query.paymentMethod !== undefined) and.push({ paymentMethod: query.paymentMethod });
  if (query.syncStatus !== undefined) and.push(orderSyncWhere(query.syncStatus));
  const from = query.createdFrom === undefined ? undefined : localMidnight(query.createdFrom);
  const to = query.createdTo === undefined ? undefined : localMidnight(query.createdTo);
  if (from && to && from > to) throw new BadRequestException('Invalid order date range.');
  if (from || to) {
    and.push({ createdAt: {
      ...(from ? { gte: from } : {}),
      ...(to ? { lt: new Date(to.getTime() + 86_400_000) } : {}),
    } });
  }
  return and.length ? { AND: and } : {};
}

export function adminOrderSort(sort: AdminOrderQueryDto['sort']): Prisma.OrderOrderByWithRelationInput[] {
  if (sort !== 'NEWEST' && sort !== 'OLDEST') throw new BadRequestException('Invalid order sort.');
  const direction = sort === 'NEWEST' ? 'desc' : 'asc';
  return [{ createdAt: direction }, { id: direction }];
}
