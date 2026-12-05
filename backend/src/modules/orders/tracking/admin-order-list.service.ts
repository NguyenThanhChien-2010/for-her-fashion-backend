import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { adminOrderSort, buildAdminOrderWhere } from './admin-order-filters';
import type { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import { adminOrderListSelect, mapAdminOrderListItem } from './mapper/admin-order-list-item.mapper';

@Injectable()
export class AdminOrderListService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: Readonly<AdminOrderQueryDto>) {
    const { page, limit } = query;
    if (!Number.isInteger(page) || page < 1 || page > 2_147_483_647 ||
        !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Invalid order list parameters.');
    }
    const where = buildAdminOrderWhere(query);
    const orderBy = adminOrderSort(query.sort);
    const skip = (page - 1) * limit;
    return this.prisma.$transaction(async tx => {
      const total = await tx.order.count({ where });
      if (skip >= total) return { items: [], pagination: { page, limit, total } };
      if (skip > 2_147_483_647) throw new BadRequestException('Order page offset is too large.');
      const rows = await tx.order.findMany({ where, orderBy, skip, take: limit, select: adminOrderListSelect });
      const items = rows.map(mapAdminOrderListItem);
      if (query.syncStatus !== undefined && items.some(item => item.syncStatus !== query.syncStatus)) {
        throw new InternalServerErrorException('Inconsistent order sync filter.');
      }
      return { items, pagination: { page, limit, total } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
