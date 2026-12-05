import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { CommonModule } from '../../../common/common.module';
import { PrismaService } from '../../prisma/prisma.service';
import { OrdersModule } from '../orders.module';
import { CustomerOrdersController } from './customer-orders.controller';
import { CustomerOrderListService } from './customer-order-list.service';
import { CustomerOrderDetailService } from './customer-order-detail.service';
import { CustomerOrderHistoryService } from './customer-order-history.service';

describe('M06 tracking module DI', () => {
  it('resolves the controller and all three real tracking providers', async () => {
    const prisma = { $connect: jest.fn(), $disconnect: jest.fn(), $transaction: jest.fn() };
    const moduleRef = await Test.createTestingModule({ imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), CommonModule, OrdersModule,
    ] }).overrideProvider(PrismaService).useValue(prisma).compile();
    try {
      const scoped = moduleRef.select(OrdersModule);
      expect(scoped.get(CustomerOrdersController, { strict: true })).toBeInstanceOf(CustomerOrdersController);
      expect(scoped.get(CustomerOrderListService, { strict: true })).toBeInstanceOf(CustomerOrderListService);
      expect(scoped.get(CustomerOrderDetailService, { strict: true })).toBeInstanceOf(CustomerOrderDetailService);
      expect(scoped.get(CustomerOrderHistoryService, { strict: true })).toBeInstanceOf(CustomerOrderHistoryService);
      expect(prisma.$connect).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    } finally { await moduleRef.close(); }
  });
});
