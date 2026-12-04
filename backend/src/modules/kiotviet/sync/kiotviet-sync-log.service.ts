import { Injectable } from '@nestjs/common';
import { Prisma, SyncDirection } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class KiotVietSyncLogService {
  constructor(private readonly prisma: PrismaService) {}

  record(input: {
    orderId?: number;
    direction: SyncDirection;
    endpoint: string;
    request?: unknown;
    response?: unknown;
    httpStatus?: number;
    success: boolean;
  }): Promise<unknown> {
    return this.prisma.syncLog.create({
      data: {
        orderId: input.orderId,
        direction: input.direction,
        endpoint: input.endpoint,
        request: this.toJson(this.redact(input.request)),
        response: this.toJson(input.response),
        httpStatus: input.httpStatus,
        success: input.success,
      },
    });
  }

  private redact(value: unknown): unknown {
    if (!value || typeof value !== 'object') return value;
    const clone = structuredClone(value) as Record<string, unknown>;
    if (clone.customer && typeof clone.customer === 'object') {
      const customer = clone.customer as Record<string, unknown>;
      if (customer.contactNumber) customer.contactNumber = '[REDACTED]';
      if (customer.email) customer.email = '[REDACTED]';
    }
    return clone;
  }

  private toJson(value: unknown): Prisma.InputJsonValue | undefined {
    return value === undefined
      ? undefined
      : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue);
  }
}
