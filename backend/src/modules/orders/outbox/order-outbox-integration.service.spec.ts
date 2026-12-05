import { InternalServerErrorException } from '@nestjs/common';
import { DeliveryStatus, PaymentMethod, PaymentStatus, SyncType } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import type { KiotVietOutboxService } from '../../kiotviet/sync/kiotviet-outbox.service';
import type { PersistedOrder } from '../persistence/order-persistence.service';
import { OrderOutboxIntegrationService, orderPushKey } from './order-outbox-integration.service';

describe('M06 KiotViet outbox integration', () => {
  const enqueue = jest.fn();
  const processDue = jest.fn();
  const service = new OrderOutboxIntegrationService({ enqueue, processDue } as unknown as KiotVietOutboxService);
  const tx = {} as Prisma.TransactionClient;
  const row = { id: 5, orderId: 99, type: SyncType.PUSH_ORDER, idempotencyKey: 'M08-PUSH-ORDER-99' };
  const cod = (): PersistedOrder => ({
    id: 99, version: 1, paymentMethod: PaymentMethod.COD,
    paymentStatus: PaymentStatus.UNPAID, deliveryStatus: DeliveryStatus.NOT_SHIPPED,
    status: 'AWAITING_CONFIRMATION', paymentExpiresAt: null,
  }) as PersistedOrder;
  const momo = (): PersistedOrder => ({ ...cod(), paymentMethod: PaymentMethod.MOMO,
    status: 'AWAITING_PAYMENT', paymentExpiresAt: new Date('2026-12-05T09:15:00Z') });
  beforeEach(() => { jest.resetAllMocks(); enqueue.mockResolvedValue(row); });
  afterEach(() => { expect(processDue).not.toHaveBeenCalled(); });

  it('OB-01 enqueues COD with exact transaction and stable key', async () => {
    await expect(service.enqueueForNewOrder(tx, cod())).resolves.toEqual({ kind: 'KIOTVIET_QUEUED', outboxId: 5 });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(tx, { orderId: 99, type: SyncType.PUSH_ORDER,
      payload: { orderId: '99' }, idempotencyKey: 'M08-PUSH-ORDER-99' });
    expect(enqueue.mock.calls[0][0]).toBe(tx);
  });
  it('OB-02 defers unpaid MOMO', async () => {
    await expect(service.enqueueForNewOrder(tx, momo())).resolves.toEqual({ kind: 'AWAITING_PAYMENT' });
    expect(enqueue).not.toHaveBeenCalled();
  });
  it('OB-03 stable order key independent of request key', () => {
    expect(orderPushKey(99)).toBe(orderPushKey(99));
    expect(orderPushKey(100)).not.toBe(orderPushKey(99));
    expect(orderPushKey(2147483647).length).toBeLessThanOrEqual(100);
  });
  it.each([0, -1, 1.5, NaN, Infinity, 2147483648])('OB-04 rejects invalid ID %p', async (id) => {
    await expect(service.enqueueForNewOrder(tx, { ...cod(), id })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(enqueue).not.toHaveBeenCalled();
  });
  it.each([
    { status: 'CANCELLED' }, { status: 'AWAITING_PAYMENT' },
    { paymentStatus: PaymentStatus.PAID }, { deliveryStatus: DeliveryStatus.DELIVERED },
    { version: 2 }, { paymentExpiresAt: new Date() },
  ])('OB-05 rejects noninitial COD %p', async (change) => {
    await expect(service.enqueueForNewOrder(tx, { ...cod(), ...change })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(enqueue).not.toHaveBeenCalled();
  });
  it.each([{ paymentExpiresAt: null }, { paymentExpiresAt: new Date(NaN) },
    { status: 'AWAITING_CONFIRMATION' }, { paymentStatus: PaymentStatus.PAID }])('OB-06 rejects inconsistent MOMO %p', async (change) => {
    await expect(service.enqueueForNewOrder(tx, { ...momo(), ...change })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(enqueue).not.toHaveBeenCalled();
  });
  it.each([{ id: 0 }, { orderId: 100 }, { type: SyncType.SYNC_STATUS }, { idempotencyKey: 'other' }])('OB-07 rejects conflicting upsert result %p', async (change) => {
    enqueue.mockResolvedValueOnce({ ...row, ...change });
    await expect(service.enqueueForNewOrder(tx, cod())).rejects.toBeInstanceOf(InternalServerErrorException);
  });
  it('OB-08 propagates enqueue failure without retry', async () => {
    const error = new Error('Outbox write failed');
    enqueue.mockRejectedValueOnce(error);
    await expect(service.enqueueForNewOrder(tx, cod())).rejects.toBe(error);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
  it('OB-09 leaves order unchanged', async () => {
    const order = Object.freeze(cod());
    const before = JSON.stringify(order);
    await service.enqueueForNewOrder(tx, order);
    expect(JSON.stringify(order)).toBe(before);
  });
  it('OB-10 repeats the same key if explicitly invoked twice', async () => {
    await service.enqueueForNewOrder(tx, cod());
    await service.enqueueForNewOrder(tx, cod());
    expect(enqueue.mock.calls[0][1]).toEqual(enqueue.mock.calls[1][1]);
  });
});
