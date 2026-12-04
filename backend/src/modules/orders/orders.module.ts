import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { InventoryModule } from '../inventory/inventory.module';
import { VouchersModule } from '../vouchers/vouchers.module';
import { MembershipModule } from '../membership/membership.module';

import { CheckoutQuoteService } from './checkout/checkout-quote.service';
import { CheckoutQuoteApplicationService } from './checkout/checkout-quote-application.service';

import { CheckoutQuoteController } from './checkout/checkout-quote.controller';

@Module({
  imports: [
    PrismaModule,
    InventoryModule,
    VouchersModule,
    MembershipModule,
  ],
  controllers: [CheckoutQuoteController],
  providers: [
    CheckoutQuoteService,
    CheckoutQuoteApplicationService,
  ],
  exports: [],
})
export class OrdersModule {}
