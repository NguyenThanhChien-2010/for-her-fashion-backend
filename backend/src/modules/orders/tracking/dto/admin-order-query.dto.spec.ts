import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AdminAccountOrderParamsDto, AdminOrderQueryDto, ADMIN_ORDER_STATUSES } from './admin-order-query.dto';

describe('M06 admin order query DTO', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const query = (input: Record<string, unknown>) =>
    pipe.transform(input, { type: 'query', metatype: AdminOrderQueryDto }) as Promise<AdminOrderQueryDto>;
  const params = (accountId: unknown) =>
    pipe.transform({ accountId }, { type: 'param', metatype: AdminAccountOrderParamsDto }) as Promise<AdminAccountOrderParamsDto>;

  it('defaults pagination and sorting', async () => {
    expect(await query({})).toMatchObject({ page: 1, limit: 20, sort: 'NEWEST' });
  });
  it('accepts all filters together', async () => {
    const filters = { q: 'FH123', status: 'DELIVERED', paymentMethod: 'COD', syncStatus: 'CONFIRMED',
      createdFrom: '2026-11-25', createdTo: '2026-11-27', sort: 'OLDEST' };
    expect(await query({ ...filters, page: '2', limit: '100' })).toMatchObject({ ...filters, page: 2, limit: 100 });
  });
  it.each(ADMIN_ORDER_STATUSES)('accepts status %s', async status => {
    expect((await query({ status })).status).toBe(status);
  });
  it.each(['COD', 'MOMO'])('accepts payment method %s', async paymentMethod => {
    expect((await query({ paymentMethod })).paymentMethod).toBe(paymentMethod);
  });
  it.each(['PENDING', 'CONFIRMED', 'NEEDS_RECONCILIATION'])('accepts sync status %s', async syncStatus => {
    expect((await query({ syncStatus })).syncStatus).toBe(syncStatus);
  });
  it.each(['2024-02-29', '2026-12-31'])('accepts calendar date %s', async createdFrom => {
    expect((await query({ createdFrom })).createdFrom).toBe(createdFrom);
  });
  it.each(['2026-02-29', '2026-04-31', '2026-13-01', '2026-1-01', '2026-01-01T00:00:00Z', '2026-01-01\n', '', null, ['2026-01-01']])('rejects invalid date %p', async value => {
    await expect(query({ createdFrom: value })).rejects.toBeInstanceOf(BadRequestException);
    await expect(query({ createdTo: value })).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each(['', ' ', 'x'.repeat(256), null, 123, ['FH123']])('rejects invalid search %p', async q => {
    await expect(query({ q })).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each(['status', 'paymentMethod', 'syncStatus', 'sort'])('rejects invalid enum %s', async key => {
    await expect(query({ [key]: 'UNKNOWN' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(query({ [key]: null })).rejects.toBeInstanceOf(BadRequestException);
    await expect(query({ [key]: ['UNKNOWN'] })).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each([{ page: '0' }, { limit: '101' }, { page: ['1'] }, { userId: '1' }, { paymentStatus: 'PAID' }])('rejects invalid or undeclared query %j', async input => {
    await expect(query(input)).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each(['1', '2147483647'])('accepts account ID %s', async accountId => {
    expect((await params(accountId)).accountId).toBe(accountId);
  });
  it.each(['0', '01', '-1', '2147483648', '1\n', 'abc', 1, null, ['1']])('rejects invalid account ID %p', async accountId => {
    await expect(params(accountId)).rejects.toBeInstanceOf(BadRequestException);
  });
});
