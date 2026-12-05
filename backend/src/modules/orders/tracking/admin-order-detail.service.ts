import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import {
  mapOrderReadRow,
  orderReadInclude,
} from './customer-order-list.service';

@Injectable()
export class AdminOrderDetailService {
  constructor(private readonly prisma: PrismaService) {}

  async detail(orderId: string) {
    if (
      typeof orderId !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(orderId) ||
      /\s/.test(orderId)
    ) {
      throw new BadRequestException('Invalid order ID.');
    }

    const id = Number(orderId);

    return this.prisma.$transaction(
      async tx => {
        const row = await tx.order.findUnique({
          where: { id },
          include: orderReadInclude,
        });

        if (!row || row.id !== id) {
          throw new NotFoundException('Order not found.');
        }

        return mapOrderReadRow(row);
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }
}
