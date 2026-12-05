import { InternalServerErrorException } from '@nestjs/common';
import { DeliveryStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import type { PersistedOrder } from '../persistence/order-persistence.service';
import { OrderCreatedEventService } from './order-created-event.service';

describe('M06 OrderCreated EventOutbox', () => {
  const create = jest.fn();
  const tx = { eventOutbox: { create } } as unknown as Prisma.TransactionClient;
  const service = new OrderCreatedEventService();
  const cod = (): PersistedOrder => ({
    id: 99, version: 1, paymentMethod: PaymentMethod.COD,
    paymentStatus: PaymentStatus.UNPAID, deliveryStatus: DeliveryStatus.NOT_SHIPPED,
    status: 'AWAITING_CONFIRMATION', paymentExpiresAt: null,
  }) as PersistedOrder;
  beforeEach(() => { jest.resetAllMocks(); create.mockResolvedValue({ id: 1n }); });

  it('EV-01 creates OrderCreated in the same transaction for COD', async () => {
    await service.record(tx, cod());
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ data: {
      eventType: 'OrderCreated', aggregateType: 'Order', aggregateId: '99',
      payload: { orderId: '99', paymentMethod: PaymentMethod.COD },
    } });
  });
  it('EV-02 records MOMO event without queuing KiotViet', async () => {
    await service.record(tx, { ...cod(), paymentMethod: PaymentMethod.MOMO,
      status: 'AWAITING_PAYMENT', paymentExpiresAt: new Date('2026-12-05T09:15:00Z') });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data.payload.paymentMethod).toBe('MOMO');
  });
  it.each([{ id: 0 }, { version: 2 }, { status: 'CANCELLED' },
    { paymentStatus: PaymentStatus.PAID }, { deliveryStatus: DeliveryStatus.DELIVERED },
    { paymentExpiresAt: new Date() }])('EV-03 rejects invalid initial COD %p', async (change) => {
    await expect(service.record(tx, { ...cod(), ...change })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(create).not.toHaveBeenCalled();
  });
  it('EV-04 propagates DB error to rollback transaction', async () => {
    const error = new Error('DB write failed');
    create.mockRejectedValueOnce(error);
    await expect(service.record(tx, cod())).rejects.toBe(error);
  });
});
