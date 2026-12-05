import { Injectable } from '@nestjs/common';

import { OrderInventoryIntegrationService } from '../inventory/order-inventory-integration.service';

import { OrderPromotionIntegrationService } from '../promotion/order-promotion-integration.service';

import { OrderOutboxIntegrationService } from '../outbox/order-outbox-integration.service';

import { OrderCreatedEventService } from '../outbox/order-created-event.service';

import type { PersistedOrder } from '../persistence/order-persistence.service';

import type { OrderPlacementTransactionContext } from './order-placement-application.service';

import type { OrderInventoryIntegrationResult } from '../inventory/order-inventory-integration.service';

import type { OrderPromotionIntegrationResult } from '../promotion/order-promotion-integration.service';

import type { OrderOutboxResult } from '../outbox/order-outbox-integration.service';

export interface OrderCreationOrchestrationResult {
  order: PersistedOrder;
  inventory: OrderInventoryIntegrationResult['inventory'];
  promotion: OrderPromotionIntegrationResult;
  outbox: OrderOutboxResult;
}

@Injectable()
export class OrderCreationOrchestrationService {
  constructor(
    private readonly inventory: OrderInventoryIntegrationService,
    private readonly promotion: OrderPromotionIntegrationService,
    private readonly outbox: OrderOutboxIntegrationService,
    private readonly events: OrderCreatedEventService,
  ) {}

  /**
   * Internal transaction operation.
   *
   * The caller owns idempotency, validation and the transaction.
   * Never call directly from a controller.
   *
   * Any failure must propagate to the transaction owner.
   * No external requests or nested transactions.
   */
  async execute(
    context: Readonly<OrderPlacementTransactionContext>,
  ): Promise<OrderCreationOrchestrationResult> {
    const { order, inventory } =
      await this.inventory.createAndDeduct(context);

    const promotion = await this.promotion.apply(
      context,
      order,
    );

    const outbox = await this.outbox.enqueueForNewOrder(
      context.tx,
      order,
    );

    await this.events.record(
      context.tx,
      order,
    );

    return {
      order,
      inventory,
      promotion,
      outbox,
    };
  }
}
