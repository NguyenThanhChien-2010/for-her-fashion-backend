import { Module } from '@nestjs/common';
import { AdminBannersController } from './admin-banners.controller';
import { BannersService } from './banners.service';
import { PublicBannersController } from './public-banners.controller';

@Module({
  controllers: [PublicBannersController, AdminBannersController],
  providers: [BannersService],
  exports: [BannersService],
})
export class BannersModule {}
