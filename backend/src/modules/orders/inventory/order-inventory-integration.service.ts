import { Injectable } from '@nestjs/common';

import {
  OrderInventoryService,
} from '../../inventory/orders/order-inventory.service';

import type {
  OrderStockResult,
} from '../../inventory/orders/order-inventory.service';

import {
  OrderPersistenceService,
} from '../persistence/order-persistence.service';

import type {
  PersistedOrder,
} from '../persistence/order-persistence.service';

import type {
  OrderPlacementTransactionContext,
} from '../placement/order-placement-application.service';

export interface OrderInventoryIntegrationResult {
  order: PersistedOrder;
  inventory: OrderStockResult[];
}

@Injectable()
export class OrderInventoryIntegrationService {
  constructor(
    private readonly persistence: OrderPersistenceService,

    private readonly inventory: OrderInventoryService,
  ) {}

  /**
   * Internal order creation stage.
   *
   * The supplied transaction must use ReadCommitted.
   * Common Idempotency owns the transaction.
   *
   * M03 owns stock locking, deduction, inventory
   * movement and pending inventory effects.
   *
   * Never catch and commit an inventory failure.
   */
  async createAndDeduct(
    context: Readonly<OrderPlacementTransactionContext>,
  ): Promise<OrderInventoryIntegrationResult> {
    // 1. Persist the order and its item snapshots.
    const order = await this.persistence.create(
      context,
    );

    // 2. M03 reads the persisted order items and
    // deducts stock using the same transaction.
    const inventory =
      await this.inventory.deductForOrder(
        context.tx,
        order.id,
      );

    // 3. Return internal results to the next stage.
    // No commit or external synchronization here.
    return {
      order,
      inventory,
    };
  }
}
