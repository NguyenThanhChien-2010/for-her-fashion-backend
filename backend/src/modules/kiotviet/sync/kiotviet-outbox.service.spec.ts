import { ConfigService } from '@nestjs/config';
import { OutboxStatus, SyncType } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { KiotVietApiError } from '../client/kiotviet-api.error';
import { KiotVietOrderService } from '../orders/kiotviet-order.service';
import { KiotVietOutboxService } from './kiotviet-outbox.service';
import { KiotVietSyncLogService } from './kiotviet-sync-log.service';

function row(attempts = 0) {
  return {
    id: 1,
    orderId: 10,
    type: SyncType.PUSH_ORDER,
    payload: {},
    status: attempts ? OutboxStatus.FAILED : OutboxStatus.PENDING,
    attempts,
    nextRetryAt: attempts ? new Date(0) : null,
    lastError: null,
    idempotencyKey: 'order:10',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('KiotVietOutboxService', () => {
  function fixture(existingLink = false, attempts = 0) {
    const current = row(attempts);
    const prisma = {
      syncOutbox: {
        findMany: jest.fn().mockResolvedValue([current]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;
    const orders = {
      getLocalOrder: jest.fn().mockResolvedValue({
        id: 10,
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        kiotvietLink: existingLink ? { kiotvietOrderId: '99' } : null,
      }),
      buildCreateRequest: jest.fn().mockReturnValue({ description: 'test' }),
      reconcileUnknownCreation: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({
        id: 99,
        code: 'DH-99',
        statusValue: 'Phiếu tạm',
      }),
      persistLink: jest.fn().mockResolvedValue(undefined),
    } as unknown as KiotVietOrderService;
    const logs = {
      record: jest.fn().mockResolvedValue(undefined),
    } as unknown as KiotVietSyncLogService;
    const config = {
      get: jest.fn((_key: string, fallback: unknown) => fallback),
    } as unknown as ConfigService;
    return {
      service: new KiotVietOutboxService(prisma, orders, logs, config),
      prisma: prisma as unknown as {
        syncOutbox: { update: jest.Mock };
      },
      orders: orders as unknown as {
        create: jest.Mock;
        reconcileUnknownCreation: jest.Mock;
        persistLink: jest.Mock;
      },
    };
  }

  it('does not create a second KiotViet order when a link already exists', async () => {
    const f = fixture(true);

    await f.service.processDue();

    expect(f.orders.create).not.toHaveBeenCalled();
    expect(f.prisma.syncOutbox.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: OutboxStatus.DONE }),
      }),
    );
  });

  it('reconciles an earlier uncertain attempt before posting again', async () => {
    const f = fixture(false, 1);
    f.orders.reconcileUnknownCreation.mockResolvedValue({
      id: 99,
      code: 'DH-99',
      statusValue: 'Phiếu tạm',
    });

    await f.service.processDue();

    expect(f.orders.reconcileUnknownCreation).toHaveBeenCalledTimes(1);
    expect(f.orders.create).not.toHaveBeenCalled();
    expect(f.orders.persistLink).toHaveBeenCalledTimes(1);
  });

  it('schedules a retry after an uncertain timeout', async () => {
    const f = fixture();
    f.orders.create.mockRejectedValue(
      new KiotVietApiError('timeout', undefined, true, true),
    );

    await f.service.processDue();

    expect(f.prisma.syncOutbox.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: OutboxStatus.FAILED,
          attempts: 1,
          nextRetryAt: expect.any(Date),
        }),
      }),
    );
  });
});
