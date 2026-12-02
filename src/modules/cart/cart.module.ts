import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { WishlistController } from './wishlist/wishlist.controller';
import { WishlistService } from './wishlist/wishlist.service';

@Module({
  imports: [PrismaModule],
  controllers: [WishlistController],
  providers: [WishlistService],
})
export class CartModule {}
