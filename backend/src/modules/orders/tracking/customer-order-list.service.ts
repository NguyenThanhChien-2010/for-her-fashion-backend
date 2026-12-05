import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { OutboxStatus, Prisma, SyncState, SyncType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { productImagesQuery, toProductImage } from '../../products/product-image.mapper';
import type { OrderCreationImage } from '../placement/order-creation-response.mapper';
import type { CustomerOrderQueryDto } from './dto/customer-order-query.dto';
import { mapOrderReadResponse } from './mapper/order-read.mapper';

export const orderReadInclude = {
  user: { select: { fullName: true } },
  items: {
    orderBy: { id: 'asc' },
    include: { variant: { select: { colorId: true, product: { select: { images: productImagesQuery } } } } },
  },
  kiotvietLink: { select: { kiotvietOrderId: true, kiotvietCode: true, lastSyncedAt: true } },
  syncOutbox: {
    where: { type: { in: [SyncType.PUSH_ORDER, SyncType.SYNC_STATUS] } },
    select: { status: true, nextRetryAt: true },
  },
} satisfies Prisma.OrderInclude;

type ReadRow = Prisma.OrderGetPayload<{ include: typeof orderReadInclude }>;

// Conservative local projection; not a remote KiotViet verification.
export function resolveOrderSyncStatus(row: Pick<ReadRow, 'kiotvietLink' | 'syncOutbox'>): SyncState {
  const link = row.kiotvietLink;
  if (row.syncOutbox.some(job => job.status === OutboxStatus.FAILED && job.nextRetryAt === null)) {
    return SyncState.NEEDS_RECONCILIATION;
  }
  if (row.syncOutbox.some(job => job.status !== OutboxStatus.DONE)) {
    return SyncState.PENDING;
  }
  if (link?.kiotvietOrderId && link.kiotvietCode && link.lastSyncedAt) {
    return SyncState.CONFIRMED;
  }
  if (link || row.syncOutbox.length > 0) {
    return SyncState.NEEDS_RECONCILIATION;
  }
  return SyncState.PENDING;
}

export function mapOrderReadRow(row: ReadRow) {
  const imagesByVariantId = new Map<number, OrderCreationImage>();
  for (const item of row.items) {
    const images = item.variant.product.images;
    const selected = images.find(image => image.colorId === item.variant.colorId)
      ?? images.find(image => image.colorId === null);
    if (!selected || !Number.isInteger(selected.fileId) || selected.fileId <= 0 || !selected.file.storageKey.trim()) {
      throw new InternalServerErrorException('Missing order image metadata.');
    }
    const image = toProductImage(selected);
    imagesByVariantId.set(item.variantId, { fileId: image.fileId, url: image.url });
  }
  return mapOrderReadResponse(row, {
    customerName: row.user.fullName,
    imagesByVariantId,
    kiotOrderCode: row.kiotvietLink?.kiotvietCode ?? null,
    syncStatus: resolveOrderSyncStatus(row),
  });
}

@Injectable()
export class CustomerOrderListService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: number, query: Readonly<CustomerOrderQueryDto>) {
    const { page, limit } = query;
    if (!Number.isInteger(userId) || userId < 1 || userId > 2_147_483_647 ||
        !Number.isInteger(page) || page < 1 || page > 2_147_483_647 ||
        !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Invalid order list parameters.');
    }
    const skip = (page - 1) * limit;
    return this.prisma.$transaction(async tx => {
      const where = { userId };
      const total = await tx.order.count({ where });
      if (skip >= total) {
        return { items: [], pagination: { page, limit, total } };
      }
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
      return { items: rows.map(mapOrderReadRow), pagination: { page, limit, total } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
