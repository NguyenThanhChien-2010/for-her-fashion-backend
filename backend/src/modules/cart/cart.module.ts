import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { CheckoutContextController } from './checkout/checkout-context.controller';
import { CheckoutContextService } from './checkout/checkout-context.service';
import { WishlistController } from './wishlist/wishlist.controller';
import { WishlistService } from './wishlist/wishlist.service';

@Module({
  imports: [PrismaModule],
  controllers: [CartController, CheckoutContextController, WishlistController],
  providers: [CartService, CheckoutContextService, WishlistService],
})
export class CartModule {}
