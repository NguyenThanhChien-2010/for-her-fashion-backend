import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { CommonModule } from '../../../common/common.module';
import { PrismaService } from '../../prisma/prisma.service';
import { OrdersModule } from '../orders.module';

import { AdminOrdersController } from './admin-orders.controller';
import { AdminAccountOrdersController } from './admin-account-orders.controller';
import { AdminOrderListService } from './admin-order-list.service';
import { AdminOrderDetailService } from './admin-order-detail.service';
import { AdminOrderHistoryService } from './admin-order-history.service';
import { AdminAccountOrderListService } from './admin-account-order-list.service';

describe('M06 admin order tracking DI', () => {
  it('resolves both controllers and all four real services', async () => {
    const prisma = {
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      $transaction: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
        }),
        CommonModule,
        OrdersModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    try {
      const scoped = moduleRef.select(OrdersModule);

      expect(
        scoped.get(AdminOrdersController, { strict: true }),
      ).toBeInstanceOf(AdminOrdersController);

      expect(
        scoped.get(AdminAccountOrdersController, { strict: true }),
      ).toBeInstanceOf(AdminAccountOrdersController);

      expect(
        scoped.get(AdminOrderListService, { strict: true }),
      ).toBeInstanceOf(AdminOrderListService);

      expect(
        scoped.get(AdminOrderDetailService, { strict: true }),
      ).toBeInstanceOf(AdminOrderDetailService);

      expect(
        scoped.get(AdminOrderHistoryService, { strict: true }),
      ).toBeInstanceOf(AdminOrderHistoryService);

      expect(
        scoped.get(AdminAccountOrderListService, { strict: true }),
      ).toBeInstanceOf(AdminAccountOrderListService);

      expect(prisma.$connect).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();

    } finally {
      await moduleRef.close();
    }
  });
});
