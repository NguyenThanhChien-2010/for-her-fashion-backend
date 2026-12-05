import {
  ConflictException,
} from '@nestjs/common';

import {
  PaymentMethod,
  Prisma,
} from '@prisma/client';

import type {
  OrderInventoryService,
  OrderStockResult,
} from '../../inventory/orders/order-inventory.service';

import type {
  OrderPersistenceService,
  PersistedOrder,
} from '../persistence/order-persistence.service';

import type {
  OrderPlacementTransactionContext,
} from '../placement/order-placement-application.service';

import {
  OrderInventoryIntegrationService,
} from './order-inventory-integration.service';

describe('M06 Order Inventory Integration', () => {
  const create = jest.fn<
    Promise<PersistedOrder>,
    [Readonly<OrderPlacementTransactionContext>]
  >();

  const deductForOrder = jest.fn<
    Promise<OrderStockResult[]>,
    [Prisma.TransactionClient, number]
  >();

  const assertAvailable = jest.fn();

  const tx = {
    inventory: {
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },

    inventoryMovement: {
      create: jest.fn(),
    },

    pendingInventoryEffect: {
      create: jest.fn(),
    },

    order: {
      create: jest.fn(),
      update: jest.fn(),
    },

    syncOutbox: {
      create: jest.fn(),
    },

    $transaction: jest.fn(),
  };

  const persistence = {
    create,
  } as unknown as OrderPersistenceService;

  const inventory = {
    deductForOrder,
    assertAvailable,
  } as unknown as OrderInventoryService;

  const service =
    new OrderInventoryIntegrationService(
      persistence,
      inventory,
    );

  function makeContext():
    OrderPlacementTransactionContext {
    return {
      tx: tx as unknown as Prisma.TransactionClient,
    } as OrderPlacementTransactionContext;
  }

  function makeOrder(
    paymentMethod: PaymentMethod = PaymentMethod.COD,
    id = 999,
  ): PersistedOrder {
    // Only fields consumed by this orchestration
    // stage are populated in the isolated mock.
    return {
      id,
      paymentMethod,
      status:
        paymentMethod === PaymentMethod.COD
          ? 'AWAITING_CONFIRMATION'
          : 'AWAITING_PAYMENT',
      paymentStatus: 'UNPAID',
      deliveryStatus: 'NOT_SHIPPED',
      items: [
        {
          id: 1001,
          variantId: 101,
          quantity: 2,
        },
        {
          id: 1002,
          variantId: 102,
          quantity: 3,
        },
      ],
    } as PersistedOrder;
  }

  function makeStockResult(
    replayed = false,
  ): OrderStockResult[] {
    // Opaque M03 results are passed through.
    // Actual ledger persistence is tested by M03.
    return [
      { replayed },
      { replayed },
    ] as OrderStockResult[];
  }

  beforeEach(() => {
    jest.resetAllMocks();

    create.mockResolvedValue(
      makeOrder(),
    );

    deductForOrder.mockResolvedValue(
      makeStockResult(),
    );
  });

  afterEach(() => {
    // No duplicated inventory business logic.
    expect(assertAvailable).not.toHaveBeenCalled();

    expect(
      tx.inventory.update,
    ).not.toHaveBeenCalled();

    expect(
      tx.inventory.updateMany,
    ).not.toHaveBeenCalled();

    expect(
      tx.inventory.create,
    ).not.toHaveBeenCalled();

    expect(
      tx.inventoryMovement.create,
    ).not.toHaveBeenCalled();

    expect(
      tx.pendingInventoryEffect.create,
    ).not.toHaveBeenCalled();

    // Persistence owns order writes.
    expect(tx.order.create).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();

    // The later outbox stage owns synchronization.
    expect(
      tx.syncOutbox.create,
    ).not.toHaveBeenCalled();

    // Common Idempotency owns the transaction.
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  it('II-01 persists the order before deducting stock', async () => {
    const context = makeContext();

    await service.createAndDeduct(context);

    expect(create).toHaveBeenCalledTimes(1);

    expect(deductForOrder).toHaveBeenCalledTimes(1);

    expect(
      create.mock.invocationCallOrder[0],
    ).toBeLessThan(
      deductForOrder.mock.invocationCallOrder[0],
    );
  });

  it('II-02 uses the exact supplied transaction context', async () => {
    const context = makeContext();

    await service.createAndDeduct(context);

    expect(create.mock.calls[0][0]).toBe(
      context,
    );

    expect(
      deductForOrder.mock.calls[0][0],
    ).toBe(context.tx);
  });

  it('II-03 passes the persisted order ID to M03', async () => {
    const context = makeContext();

    create.mockResolvedValueOnce(
      makeOrder(PaymentMethod.COD, 456),
    );

    await service.createAndDeduct(context);

    expect(deductForOrder).toHaveBeenCalledWith(
      context.tx,
      456,
    );
  });

  it.each([
    PaymentMethod.COD,
    PaymentMethod.MOMO,
  ])(
    'II-04 deducts stock for an initial %s order',
    async (method) => {
      const order = makeOrder(method);

      create.mockResolvedValueOnce(order);

      const result =
        await service.createAndDeduct(
          makeContext(),
        );

      expect(result.order).toBe(order);

      expect(
        deductForOrder,
      ).toHaveBeenCalledTimes(1);
    },
  );

  it('II-05 returns the persisted order and M03 results', async () => {
    const order = makeOrder();
    const stock = makeStockResult();

    create.mockResolvedValueOnce(order);

    deductForOrder.mockResolvedValueOnce(stock);

    const result =
      await service.createAndDeduct(
        makeContext(),
      );

    expect(result.order).toBe(order);

    expect(result.inventory).toBe(stock);
  });

  it('II-06 delegates multi-SKU deduction to one M03 call', async () => {
    const order = makeOrder();

    create.mockResolvedValueOnce(order);

    await service.createAndDeduct(
      makeContext(),
    );

    expect(order.items).toHaveLength(2);

    expect(
      deductForOrder,
    ).toHaveBeenCalledTimes(1);
  });

  it('II-07 preserves insufficient stock error', async () => {
    const error = new ConflictException({
      code: 'INSUFFICIENT_STOCK',
      message: 'SKU không đủ tồn bán.',
      details: [
        {
          field: 'items.quantity',
          message: 'Kiểm tra lại số lượng.',
        },
      ],
    });

    deductForOrder.mockRejectedValueOnce(error);

    await expect(
      service.createAndDeduct(
        makeContext(),
      ),
    ).rejects.toBe(error);
  });

  it('II-08 does not deduct if persistence fails', async () => {
    const error = new ConflictException(
      'Order persistence conflict',
    );

    create.mockRejectedValueOnce(error);

    await expect(
      service.createAndDeduct(
        makeContext(),
      ),
    ).rejects.toBe(error);

    expect(
      deductForOrder,
    ).not.toHaveBeenCalled();
  });

  it('II-09 propagates stock version conflicts', async () => {
    const error = new ConflictException({
      code: 'CONFLICT',
      message: 'Tồn kho đã thay đổi.',
      details: [],
    });

    deductForOrder.mockRejectedValueOnce(error);

    await expect(
      service.createAndDeduct(
        makeContext(),
      ),
    ).rejects.toBe(error);
  });

  it('II-10 propagates transaction deadlock errors', async () => {
    const error =
      new Prisma.PrismaClientKnownRequestError(
        'Transaction conflict',
        {
          code: 'P2034',
          clientVersion: 'test',
        },
      );

    deductForOrder.mockRejectedValueOnce(error);

    await expect(
      service.createAndDeduct(
        makeContext(),
      ),
    ).rejects.toBe(error);
  });

  it('II-11 does not retry a failed inventory deduction', async () => {
    const error = new Error(
      'Inventory deduction failed',
    );

    deductForOrder.mockRejectedValueOnce(error);

    await expect(
      service.createAndDeduct(
        makeContext(),
      ),
    ).rejects.toBe(error);

    expect(create).toHaveBeenCalledTimes(1);

    expect(
      deductForOrder,
    ).toHaveBeenCalledTimes(1);
  });

  it('II-12 preserves replay information returned by M03', async () => {
    const stock = makeStockResult(true);

    deductForOrder.mockResolvedValueOnce(stock);

    const result =
      await service.createAndDeduct(
        makeContext(),
      );

    expect(result.inventory).toBe(stock);

    expect(
      result.inventory.every(
        (entry) => entry.replayed,
      ),
    ).toBe(true);
  });

  it('II-13 awaits persistence before invoking inventory', async () => {
    const order = makeOrder();

    let resolveOrder!:
      (value: PersistedOrder) => void;

    const pendingOrder =
      new Promise<PersistedOrder>(
        (resolve) => {
          resolveOrder = resolve;
        },
      );

    create.mockReturnValueOnce(pendingOrder);

    const pending =
      service.createAndDeduct(
        makeContext(),
      );

    expect(
      deductForOrder,
    ).not.toHaveBeenCalled();

    resolveOrder(order);

    await expect(pending).resolves.toMatchObject({
      order,
    });

    expect(
      deductForOrder,
    ).toHaveBeenCalledTimes(1);
  });

  it('II-14 awaits inventory completion before returning', async () => {
    const stock = makeStockResult();

    let resolveStock!:
      (value: OrderStockResult[]) => void;

    const pendingStock =
      new Promise<OrderStockResult[]>(
        (resolve) => {
          resolveStock = resolve;
        },
      );

    deductForOrder.mockReturnValueOnce(
      pendingStock,
    );

    let completed = false;

    const pending =
      service.createAndDeduct(
        makeContext(),
      ).then((result) => {
        completed = true;
        return result;
      });

    await Promise.resolve();

    expect(
      deductForOrder,
    ).toHaveBeenCalledTimes(1);

    expect(completed).toBe(false);

    resolveStock(stock);

    const result = await pending;

    expect(completed).toBe(true);

    expect(result.inventory).toBe(stock);
  });

  it('II-15 does not alter the persisted order', async () => {
    const order = makeOrder();

    const before = JSON.stringify(order);

    create.mockResolvedValueOnce(order);

    await service.createAndDeduct(
      makeContext(),
    );

    expect(JSON.stringify(order)).toBe(
      before,
    );
  });

  it('II-16 propagates a failure from M03 ledger persistence', async () => {
    const error =
      new Prisma.PrismaClientKnownRequestError(
        'Ledger persistence failed',
        {
          code: 'P2002',
          clientVersion: 'test',
        },
      );

    deductForOrder.mockRejectedValueOnce(error);

    await expect(
      service.createAndDeduct(
        makeContext(),
      ),
    ).rejects.toBe(error);

    expect(
      deductForOrder,
    ).toHaveBeenCalledTimes(1);
  });
});
