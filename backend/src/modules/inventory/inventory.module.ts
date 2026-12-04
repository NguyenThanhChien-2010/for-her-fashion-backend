import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';

import { InventoryService } from './public/inventory.service';
import { PublicInventoryController } from './public/public-inventory.controller';

import { AdminInventoryService } from './admin/admin-inventory.service';
import { InventoryMovementService } from './ledger/inventory-movement.service';
import { InventoryLedgerService } from './ledger/inventory-ledger.service';
import { OrderInventoryService } from './orders/order-inventory.service';
import { ReturnInventoryService } from './returns/return-inventory.service';
import { InventoryAdjustmentService } from './adjustments/inventory-adjustment.service';
import { AdminInventoryAdjustmentController } from './adjustments/admin-inventory-adjustment.controller';
import { PendingInventoryEffectService } from './reconciliation/pending-inventory-effect.service';
import { InventoryReconciliationService } from './reconciliation/inventory-reconciliation.service';
import { AdminInventoryController } from './admin/admin-inventory.controller';

@Module({
  imports: [PrismaModule],

  controllers: [
    PublicInventoryController,
    AdminInventoryController,
    AdminInventoryAdjustmentController,
  ],

  providers: [
    InventoryService,
    AdminInventoryService,
    InventoryMovementService,
    InventoryLedgerService,
    InventoryAdjustmentService,
    PendingInventoryEffectService,
    InventoryReconciliationService,
    OrderInventoryService,
    ReturnInventoryService,
  ],

  exports: [
    InventoryService,
    OrderInventoryService,
    ReturnInventoryService,
  ],
})
export class InventoryModule {}
