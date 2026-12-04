import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { AdminVouchersController } from './admin/admin-vouchers.controller';
import { AdminVouchersService } from './admin/admin-vouchers.service';
import { VoucherDiscountService } from './voucher-discount.service';

@Module({
  imports: [PrismaModule],
  controllers: [AdminVouchersController],
  providers: [AdminVouchersService, VoucherDiscountService],
  exports: [VoucherDiscountService],
})
export class VouchersModule {}
