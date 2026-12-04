import { Injectable } from '@nestjs/common';
import { OutboxStatus, SyncType } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { SyncJobQueryDto } from './dto/sync-job-query.dto';

@Injectable()
export class KiotVietSyncJobsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: SyncJobQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.syncOutbox.findMany({
        include: { order: { include: { kiotvietLink: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.syncOutbox.count(),
    ]);
    return {
      items: rows.map((row) => ({
        id: String(row.id),
        entityType: this.entityType(row.type),
        entityId: String(row.orderId),
        status: this.status(row.status, row.nextRetryAt),
        sourceReference: row.order.kiotvietLink?.kiotvietCode ?? null,
        lastConfirmedAt:
          row.status === OutboxStatus.DONE
            ? (row.order.kiotvietLink?.lastSyncedAt?.toISOString() ??
              row.updatedAt.toISOString())
            : null,
      })),
      pagination: { page, limit, total },
    };
  }

  private entityType(
    type: SyncType,
  ): 'ORDER' | 'INVENTORY' | 'MEMBERSHIP' | 'RETURN' {
    if (type === SyncType.SYNC_INVENTORY) return 'INVENTORY';
    if (type === SyncType.SYNC_CUSTOMER) return 'MEMBERSHIP';
    if (type === SyncType.SYNC_RETURN) return 'RETURN';
    return 'ORDER';
  }

  private status(
    status: OutboxStatus,
    nextRetryAt: Date | null,
  ): 'PENDING' | 'CONFIRMED' | 'NEEDS_RECONCILIATION' {
    if (status === OutboxStatus.DONE) return 'CONFIRMED';
    if (status === OutboxStatus.FAILED && nextRetryAt === null) {
      return 'NEEDS_RECONCILIATION';
    }
    return 'PENDING';
  }
}
