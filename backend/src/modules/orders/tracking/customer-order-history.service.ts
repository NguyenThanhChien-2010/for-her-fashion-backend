import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Prisma, StatusSource, type OrderStatusHistory } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import type { CustomerOrderQueryDto } from './dto/customer-order-query.dto';

const statuses = [
  'AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PREPARING',
  'SHIPPING', 'DELIVERED', 'CANCELLED', 'DELIVERY_UNSUCCESSFUL',
] as const;

function isPositiveId(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 2_147_483_647;
}

export function mapOrderHistory(row: OrderStatusHistory, orderId: number) {
  const status = statuses.find(value => value === row.toStatus);
  if (!isPositiveId(row.id) || row.orderId !== orderId || !status ||
      !(row.createdAt instanceof Date) || !Number.isFinite(row.createdAt.getTime())) {
    throw new InternalServerErrorException('Inconsistent order history.');
  }
  let source: 'WEBSITE' | 'KIOTVIET';
  switch (row.source) {
    case StatusSource.KIOTVIET: source = 'KIOTVIET'; break;
    case StatusSource.CUSTOMER:
    case StatusSource.ADMIN:
    case StatusSource.SYSTEM: source = 'WEBSITE'; break;
    default: throw new InternalServerErrorException('Unknown order history source.');
  }
  return {
    id: String(row.id), orderId: String(row.orderId),
    status, source, occurredAt: row.createdAt.toISOString(),
    // Customer history omits internal notes until a public-reason policy is agreed.
  };
}

@Injectable()
export class CustomerOrderHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async history(userId: number, orderId: string, query: Readonly<CustomerOrderQueryDto>) {
    const { page, limit } = query;
    if (!isPositiveId(userId) || typeof orderId !== 'string' ||
        !POSITIVE_INT32_ID_PATTERN.test(orderId) || /\s/.test(orderId) ||
        !isPositiveId(page) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Invalid order history parameters.');
    }
    const id = Number(orderId);
    const skip = (page - 1) * limit;
    return this.prisma.$transaction(async tx => {
      const order = await tx.order.findFirst({ where: { id, userId }, select: { id: true, userId: true } });
      if (!order || order.id !== id || order.userId !== userId) {
        throw new NotFoundException('Order not found.');
      }
      const where = { orderId: id, order: { userId } };
      const total = await tx.orderStatusHistory.count({ where });
      if (skip >= total) return { items: [], pagination: { page, limit, total } };
      if (skip > 2_147_483_647) throw new BadRequestException('Order history offset is too large.');
      const rows = await tx.orderStatusHistory.findMany({
        where, skip, take: limit, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return { items: rows.map(row => mapOrderHistory(row, id)), pagination: { page, limit, total } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
