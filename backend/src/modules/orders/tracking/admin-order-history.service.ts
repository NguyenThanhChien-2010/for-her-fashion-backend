import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import type { CustomerOrderQueryDto } from './dto/customer-order-query.dto';
import { mapOrderHistory } from './customer-order-history.service';

@Injectable()
export class AdminOrderHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async history(
    orderId: string,
    query: Readonly<CustomerOrderQueryDto>,
  ) {
    const { page, limit } = query;

    if (
      typeof orderId !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(orderId) ||
      /\s/.test(orderId) ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 2_147_483_647 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new BadRequestException(
        'Invalid order history parameters.',
      );
    }

    const id = Number(orderId);
    const skip = (page - 1) * limit;

    return this.prisma.$transaction(
      async tx => {
        const order = await tx.order.findUnique({
          where: { id },
          select: { id: true },
        });

        if (!order || order.id !== id) {
          throw new NotFoundException('Order not found.');
        }

        const where = { orderId: id };

        const total = await tx.orderStatusHistory.count({
          where,
        });

        const pagination = { page, limit, total };

        if (skip >= total) {
          return { items: [], pagination };
        }

        if (skip > 2_147_483_647) {
          throw new BadRequestException(
            'Order history offset is too large.',
          );
        }

        const rows = await tx.orderStatusHistory.findMany({
          where,
          skip,
          take: limit,
          orderBy: [
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
        });

        return {
          items: rows.map(row => mapOrderHistory(row, id)),
          pagination,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }
}
