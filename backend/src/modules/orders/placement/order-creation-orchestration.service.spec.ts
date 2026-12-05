import { PaymentMethod } from '@prisma/client';

import { OrderCreationOrchestrationService } from './order-creation-orchestration.service';

import type { OrderPlacementTransactionContext } from './order-placement-application.service';
import type { PersistedOrder } from '../persistence/order-persistence.service';

import type { OrderInventoryIntegrationService } from '../inventory/order-inventory-integration.service';
import type { OrderPromotionIntegrationService } from '../promotion/order-promotion-integration.service';
import type { OrderOutboxIntegrationService } from '../outbox/order-outbox-integration.service';
import type { OrderCreatedEventService } from '../outbox/order-created-event.service';

describe('OrderCreationOrchestrationService', () => {
  function setup(
    paymentMethod: PaymentMethod = PaymentMethod.COD,
  ) {
    const sequence: string[] = [];

    const tx = {};

    const context = {
      tx,
    } as unknown as OrderPlacementTransactionContext;

    const order = {
      id: 101,
      paymentMethod,
    } as unknown as PersistedOrder;

    const inventory = {
      createAndDeduct: jest.fn().mockImplementation(() => {
        sequence.push('inventory');

        return Promise.resolve({
          order,
          inventory: [],
        });
      }),
    };

    const promotion = {
      apply: jest.fn().mockImplementation(() => {
        sequence.push('promotion');

        return Promise.resolve({
          kind: 'NO_RESERVATION',
        });
      }),
    };

    const outboxResult =
      paymentMethod === PaymentMethod.COD
        ? {
            kind: 'KIOTVIET_QUEUED',
            outboxId: 201,
          }
        : {
            kind: 'AWAITING_PAYMENT',
          };

    const outbox = {
      enqueueForNewOrder: jest.fn().mockImplementation(() => {
        sequence.push('outbox');

        return Promise.resolve(outboxResult);
      }),
    };

    const events = {
      record: jest.fn().mockImplementation(() => {
        sequence.push('event');

        return Promise.resolve({
          id: 301,
        });
      }),
    };

    const service = new OrderCreationOrchestrationService(
      inventory as unknown as OrderInventoryIntegrationService,
      promotion as unknown as OrderPromotionIntegrationService,
      outbox as unknown as OrderOutboxIntegrationService,
      events as unknown as OrderCreatedEventService,
    );

    return {
      service,
      context,
      tx,
      order,
      inventory,
      promotion,
      outbox,
      events,
      sequence,
      outboxResult,
    };
  }

  it('ORC-01 orchestrates a COD order', async () => {
    const s = setup(PaymentMethod.COD);

    const result = await s.service.execute(s.context);

    expect(result.order).toBe(s.order);

    expect(result.outbox).toEqual({
      kind: 'KIOTVIET_QUEUED',
      outboxId: 201,
    });

    expect(s.events.record).toHaveBeenCalledTimes(1);
  });

  it('ORC-02 orchestrates a MoMo order awaiting payment', async () => {
    const s = setup(PaymentMethod.MOMO);

    const result = await s.service.execute(s.context);

    expect(result.order).toBe(s.order);

    expect(result.outbox).toEqual({
      kind: 'AWAITING_PAYMENT',
    });

    expect(s.events.record).toHaveBeenCalledTimes(1);
  });

  it('ORC-03 executes all stages in the correct order', async () => {
    const s = setup();

    await s.service.execute(s.context);

    expect(s.sequence).toEqual([
      'inventory',
      'promotion',
      'outbox',
      'event',
    ]);
  });

  it('ORC-04 forwards the original transaction context', async () => {
    const s = setup();

    await s.service.execute(s.context);

    expect(s.inventory.createAndDeduct)
      .toHaveBeenCalledWith(s.context);

    expect(s.promotion.apply)
      .toHaveBeenCalledWith(s.context, s.order);

    expect(s.outbox.enqueueForNewOrder)
      .toHaveBeenCalledWith(s.tx, s.order);

    expect(s.events.record)
      .toHaveBeenCalledWith(s.tx, s.order);
  });

  it('ORC-05 stops when inventory fails', async () => {
    const s = setup();

    const error = new Error('Inventory failure');

    s.inventory.createAndDeduct.mockRejectedValueOnce(error);

    await expect(
      s.service.execute(s.context),
    ).rejects.toBe(error);

    expect(s.promotion.apply).not.toHaveBeenCalled();
    expect(s.outbox.enqueueForNewOrder).not.toHaveBeenCalled();
    expect(s.events.record).not.toHaveBeenCalled();
  });

  it('ORC-06 stops when promotion fails', async () => {
    const s = setup();

    const error = new Error('Promotion failure');

    s.promotion.apply.mockRejectedValueOnce(error);

    await expect(
      s.service.execute(s.context),
    ).rejects.toBe(error);

    expect(s.inventory.createAndDeduct)
      .toHaveBeenCalledTimes(1);

    expect(s.outbox.enqueueForNewOrder).not.toHaveBeenCalled();
    expect(s.events.record).not.toHaveBeenCalled();
  });

  it('ORC-07 stops when KiotViet outbox fails', async () => {
    const s = setup();

    const error = new Error('Outbox failure');

    s.outbox.enqueueForNewOrder.mockRejectedValueOnce(error);

    await expect(
      s.service.execute(s.context),
    ).rejects.toBe(error);

    expect(s.inventory.createAndDeduct)
      .toHaveBeenCalledTimes(1);

    expect(s.promotion.apply).toHaveBeenCalledTimes(1);
    expect(s.events.record).not.toHaveBeenCalled();
  });

  it('ORC-08 propagates an event outbox failure', async () => {
    const s = setup();

    const error = new Error('Event outbox failure');

    s.events.record.mockRejectedValueOnce(error);

    await expect(
      s.service.execute(s.context),
    ).rejects.toBe(error);

    expect(s.inventory.createAndDeduct)
      .toHaveBeenCalledTimes(1);

    expect(s.promotion.apply).toHaveBeenCalledTimes(1);

    expect(s.outbox.enqueueForNewOrder)
      .toHaveBeenCalledTimes(1);

    expect(s.events.record).toHaveBeenCalledTimes(1);
  });

  it('ORC-09 invokes each stage exactly once per execution', async () => {
    const s = setup();

    await s.service.execute(s.context);

    expect(s.inventory.createAndDeduct)
      .toHaveBeenCalledTimes(1);

    expect(s.promotion.apply).toHaveBeenCalledTimes(1);

    expect(s.outbox.enqueueForNewOrder)
      .toHaveBeenCalledTimes(1);

    expect(s.events.record).toHaveBeenCalledTimes(1);
  });

  it('ORC-10 returns the complete internal result', async () => {
    const s = setup();

    const result = await s.service.execute(s.context);

    expect(result).toEqual({
      order: s.order,
      inventory: [],
      promotion: {
        kind: 'NO_RESERVATION',
      },
      outbox: s.outboxResult,
    });
  });
});
