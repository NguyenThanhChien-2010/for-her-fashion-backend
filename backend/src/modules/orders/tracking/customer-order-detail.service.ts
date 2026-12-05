import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import { mapOrderReadRow, orderReadInclude } from './customer-order-list.service';

@Injectable()
export class CustomerOrderDetailService {
  constructor(private readonly prisma: PrismaService) {}

  async detail(userId: number, orderId: string) {
    if (!Number.isInteger(userId) || userId < 1 || userId > 2_147_483_647 ||
        typeof orderId !== 'string' || !POSITIVE_INT32_ID_PATTERN.test(orderId) || /\s/.test(orderId)) {
      throw new BadRequestException('Invalid order detail parameters.');
    }
    const id = Number(orderId);
    return this.prisma.$transaction(async tx => {
      const row = await tx.order.findFirst({ where: { id, userId }, include: orderReadInclude });
      if (!row || row.userId !== userId || row.id !== id) {
        throw new NotFoundException('Order not found.');
      }
      return mapOrderReadRow(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
