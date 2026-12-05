import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import type { CustomerOrderQueryDto } from './dto/customer-order-query.dto';
import { mapOrderReadRow, orderReadInclude } from './customer-order-list.service';

@Injectable()
export class AdminAccountOrderListService {
  constructor(private readonly prisma: PrismaService) {}

  async list(accountId: string, query: Readonly<CustomerOrderQueryDto>) {
    const { page, limit } = query;
    if (typeof accountId !== 'string' || !POSITIVE_INT32_ID_PATTERN.test(accountId) || /\s/.test(accountId) ||
        !Number.isInteger(page) || page < 1 || page > 2_147_483_647 ||
        !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Invalid account order list parameters.');
    }
    const userId = Number(accountId);
    const skip = (page - 1) * limit;
    return this.prisma.$transaction(async tx => {
      const account = await tx.user.findFirst({
        where: { id: userId, role: UserRole.CUSTOMER },
        select: { id: true },
      });
      if (!account || account.id !== userId) {
        throw new NotFoundException('Customer account not found.');
      }
      const where = { userId };
      const total = await tx.order.count({ where });
      const pagination = { page, limit, total };
      if (skip >= total) return { items: [], pagination };
      if (skip > 2_147_483_647) {
        throw new BadRequestException('Order page offset is too large.');
      }
      const rows = await tx.order.findMany({
        where, skip, take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: orderReadInclude,
      });
      if (rows.some(row => row.userId !== userId)) {
        throw new InternalServerErrorException('Inconsistent order ownership.');
      }
      return { items: rows.map(mapOrderReadRow), pagination };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
