import { OrderShippingAddressService } from './shipping/order-shipping-address.service';

import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { InventoryModule } from '../inventory/inventory.module';
import { VouchersModule } from '../vouchers/vouchers.module';
import { MembershipModule } from '../membership/membership.module';

import { CheckoutQuoteService } from './checkout/checkout-quote.service';
import { CheckoutQuoteApplicationService } from './checkout/checkout-quote-application.service';
import { CheckoutPromotionService } from './checkout/checkout-promotion.service';
import { CheckoutQuoteController } from './checkout/checkout-quote.controller';
import { OrderCreationController } from './placement/order-creation.controller';

import { OrderQuoteValidationService } from './placement/order-quote-validation.service';
import { OrderPriceRevalidationService } from './placement/revalidation/order-price-revalidation.service';
import { OrderPromotionRevalidationService } from './placement/revalidation/order-promotion-revalidation.service';
import { OrderPlacementValidationService } from './placement/order-placement-validation.service';

import { OrderDuplicateGuard } from './placement/idempotency/order-duplicate.guard';
import { OrderPlacementApplicationService } from './placement/order-placement-application.service';

import { OrderPersistenceService } from './persistence/order-persistence.service';
import { OrderInventoryIntegrationService } from './inventory/order-inventory-integration.service';
import { KiotVietModule } from '../kiotviet/kiotviet.module';
import { OrderPromotionIntegrationService } from './promotion/order-promotion-integration.service';
import { OrderOutboxIntegrationService } from './outbox/order-outbox-integration.service';
import { OrderCreatedEventService } from './outbox/order-created-event.service';
import { OrderCreationOrchestrationService } from './placement/order-creation-orchestration.service';
import { OrderCreationMetadataService } from './placement/order-creation-metadata.service';
import { OrderCreationApplicationService } from './placement/order-creation-application.service';

import { CustomerOrdersController } from './tracking/customer-orders.controller';
import { CustomerOrderListService } from './tracking/customer-order-list.service';
import { CustomerOrderDetailService } from './tracking/customer-order-detail.service';
import { CustomerOrderHistoryService } from './tracking/customer-order-history.service';

import { AdminOrdersController } from './tracking/admin-orders.controller';
import { AdminAccountOrdersController } from './tracking/admin-account-orders.controller';
import { AdminOrderListService } from './tracking/admin-order-list.service';
import { AdminOrderDetailService } from './tracking/admin-order-detail.service';
import { AdminOrderHistoryService } from './tracking/admin-order-history.service';
import { AdminAccountOrderListService } from './tracking/admin-account-order-list.service';

@Module({
  imports: [
    KiotVietModule,
    PrismaModule,
    InventoryModule,
    VouchersModule,
    MembershipModule,
  ],
  controllers: [
    CheckoutQuoteController,
    OrderCreationController,
    CustomerOrdersController,
    AdminOrdersController,
    AdminAccountOrdersController,
  ],
  providers: [
    // M06 Checkout.
    CheckoutQuoteService,
    CheckoutQuoteApplicationService,
    CheckoutPromotionService,
    OrderShippingAddressService,

    // M06 Order Placement Validation.
    OrderQuoteValidationService,
    OrderPriceRevalidationService,
    OrderPromotionRevalidationService,
    OrderPlacementValidationService,

    // M06 Order Placement Transaction.
    OrderDuplicateGuard,
    OrderPlacementApplicationService,

    // M06 Order Persistence.
    OrderPersistenceService,

    // M06 Inventory Integration.
    OrderInventoryIntegrationService,

    // M06 Promotion Integration.
    OrderPromotionIntegrationService,

    // M06 order creation outboxes.
    OrderOutboxIntegrationService,
    OrderCreatedEventService,

    // M06 order creation orchestration.
    OrderCreationOrchestrationService,

    // M06 complete order creation application.
    OrderCreationMetadataService,
    OrderCreationApplicationService,

    // M06 Customer Order Tracking.
    CustomerOrderListService,
    CustomerOrderDetailService,
    CustomerOrderHistoryService,

    // M06 Admin Order Tracking.
    AdminOrderListService,
    AdminOrderDetailService,
    AdminOrderHistoryService,
    AdminAccountOrderListService,
  ],
  exports: [],
})
export class OrdersModule {}
