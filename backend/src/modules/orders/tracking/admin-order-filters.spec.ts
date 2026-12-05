import { BadRequestException } from '@nestjs/common';
import { PaymentMethod, SyncState } from '@prisma/client';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import { adminOrderSort, buildAdminOrderWhere, orderSyncWhere } from './admin-order-filters';

describe('M06 admin order filters', () => {
  const query = (overrides: Partial<AdminOrderQueryDto> = {}) => Object.assign(new AdminOrderQueryDto(), overrides);
  it('defaults to unfiltered orders', () => expect(buildAdminOrderWhere(query())).toEqual({}));
  it('searches code and customer name', () => expect(buildAdminOrderWhere(query({ q: 'FH123' }))).toEqual({ AND: [{ OR: [{ code: { contains: 'FH123' } }, { user: { is: { fullName: { contains: 'FH123' } } } }] }] }));
  it('escapes LIKE wildcards', () => expect(buildAdminOrderWhere(query({ q: 'A%_B' }))).toMatchObject({ AND: [{ OR: [{ code: { contains: 'A\\%\\_B' } }, { user: { is: { fullName: { contains: 'A\\%\\_B' } } } }] }] }));
  it('combines status and payment', () => expect(buildAdminOrderWhere(query({ status: 'DELIVERED', paymentMethod: PaymentMethod.COD }))).toEqual({ AND: [{ status: 'DELIVERED' }, { paymentMethod: 'COD' }] }));
  it('includes both Vietnam calendar endpoints', () => expect(buildAdminOrderWhere(query({ createdFrom: '2026-11-25', createdTo: '2026-11-27' }))).toEqual({ AND: [{ createdAt: { gte: new Date('2026-11-24T17:00:00Z'), lt: new Date('2026-11-27T17:00:00Z') } }] }));
  it('supports one day', () => expect(buildAdminOrderWhere(query({ createdFrom: '2024-02-29', createdTo: '2024-02-29' }))).toEqual({ AND: [{ createdAt: { gte: new Date('2024-02-28T17:00:00Z'), lt: new Date('2024-02-29T17:00:00Z') } }] }));
  it('supports from only', () => expect(buildAdminOrderWhere(query({ createdFrom: '2026-01-01' }))).toEqual({ AND: [{ createdAt: { gte: new Date('2025-12-31T17:00:00Z') } }] }));
  it('supports to only across year boundary', () => expect(buildAdminOrderWhere(query({ createdTo: '2026-12-31' }))).toEqual({ AND: [{ createdAt: { lt: new Date('2026-12-31T17:00:00Z') } }] }));
  it('rejects reversed dates', () => expect(() => buildAdminOrderWhere(query({ createdFrom: '2026-12-02', createdTo: '2026-12-01' }))).toThrow(BadRequestException));
  it.each(['2026-02-29', '2026-13-01', '2026-01-01\n', '0000-01-01'])('rejects invalid date %s', createdFrom => expect(() => buildAdminOrderWhere(query({ createdFrom }))).toThrow(BadRequestException));
  it.each(Object.values(SyncState))('adds sync predicate %s', syncStatus => expect(buildAdminOrderWhere(query({ syncStatus }))).toEqual({ AND: [orderSyncWhere(syncStatus)] }));
  it('confirmed requires a link and no unfinished jobs', () => expect(orderSyncWhere(SyncState.CONFIRMED)).toMatchObject({ AND: [{ syncOutbox: { none: { status: { not: 'DONE' } } } }, { kiotvietLink: { is: { AND: expect.any(Array) } } }] }));
  it('pending excludes terminal failure', () => expect(orderSyncWhere(SyncState.PENDING)).toMatchObject({ AND: [{ syncOutbox: { none: { status: 'FAILED', nextRetryAt: null } } }, { OR: expect.any(Array) }] }));
  it('reconciliation includes terminal failure', () => expect(orderSyncWhere(SyncState.NEEDS_RECONCILIATION)).toMatchObject({ OR: [{ syncOutbox: { some: { status: 'FAILED', nextRetryAt: null } } }, { AND: expect.any(Array) }] }));
  it('sorts newest with deterministic tie break', () => expect(adminOrderSort('NEWEST')).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]));
  it('sorts oldest with deterministic tie break', () => expect(adminOrderSort('OLDEST')).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]));
});
