import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StatusSource } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { KiotVietClient } from '../client/kiotviet-client.service';
import { KiotVietApiError } from '../client/kiotviet-api.error';
import { KIOT_ENDPOINTS } from '../kiotviet.constants';
import type {
  KiotVietOrderRequest,
  KiotVietOrderSnapshot,
  KiotVietPage,
} from '../kiotviet.types';
import {
  mapOrderToKiotViet,
  type OrderForKiotViet,
} from './kiotviet-order.mapper';

const orderInclude = {
  items: { include: { variant: true } },
  kiotvietLink: true,
} as const;

@Injectable()
export class KiotVietOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly client: KiotVietClient,
    private readonly config: ConfigService,
  ) {}

  async getLocalOrder(orderId: number) {
    return this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: orderInclude,
    });
  }

  buildCreateRequest(order: OrderForKiotViet): KiotVietOrderRequest {
    const branchId = this.config.get<number>('KIOT_BRANCH_ID');
    if (!branchId || !Number.isInteger(branchId) || branchId <= 0) {
      throw new KiotVietApiError('Thiếu hoặc sai cấu hình KIOT_BRANCH_ID.');
    }
    return mapOrderToKiotViet(
      order,
      branchId,
      this.config.get<boolean>('KIOT_TEST_MODE', false),
    );
  }

  create(request: KiotVietOrderRequest): Promise<KiotVietOrderSnapshot> {
    return this.client.post(KIOT_ENDPOINTS.orders, request);
  }

  getById(id: string): Promise<KiotVietOrderSnapshot> {
    return this.client.get(
      `${KIOT_ENDPOINTS.orders}/${encodeURIComponent(id)}`,
    );
  }

  getByCode(code: string): Promise<KiotVietOrderSnapshot> {
    return this.client.get(
      `${KIOT_ENDPOINTS.orders}/code/${encodeURIComponent(code)}`,
    );
  }

  async reconcileUnknownCreation(
    request: KiotVietOrderRequest,
  ): Promise<KiotVietOrderSnapshot | null> {
    const from = new Date(
      new Date(request.purchaseDate).getTime() - 5 * 60_000,
    );
    const to = new Date(
      new Date(request.purchaseDate).getTime() + 24 * 60 * 60_000,
    );
    return this.findMatchingOrder(request, from, to, 0);
  }

  async persistLink(
    orderId: number,
    snapshot: KiotVietOrderSnapshot,
  ): Promise<void> {
    const sourceModifiedAt = this.sourceModifiedAt(snapshot);
    await this.prisma.kiotvietOrderLink.upsert({
      where: { orderId },
      create: {
        orderId,
        kiotvietOrderId: String(snapshot.id),
        kiotvietCode: snapshot.code,
        lastKvStatus: snapshot.statusValue,
        lastSyncedAt: new Date(),
        lastSourceModifiedAt: sourceModifiedAt,
      },
      update: {
        kiotvietOrderId: String(snapshot.id),
        kiotvietCode: snapshot.code,
        lastKvStatus: snapshot.statusValue,
        lastSyncedAt: new Date(),
        lastSourceModifiedAt: sourceModifiedAt,
      },
    });
  }

  async syncStatus(orderId: number): Promise<'UPDATED' | 'STALE' | 'UNMAPPED'> {
    const local = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { kiotvietLink: true },
    });
    const link = local.kiotvietLink;
    if (!link?.kiotvietOrderId && !link?.kiotvietCode) {
      throw new KiotVietApiError('Đơn chưa có liên kết KiotViet.');
    }
    const snapshot = link.kiotvietOrderId
      ? await this.getById(link.kiotvietOrderId)
      : await this.getByCode(link.kiotvietCode!);
    const sourceModifiedAt = this.sourceModifiedAt(snapshot);
    if (
      sourceModifiedAt &&
      link.lastSourceModifiedAt &&
      sourceModifiedAt <= link.lastSourceModifiedAt
    ) {
      return 'STALE';
    }

    const mapping = await this.prisma.kiotvietStatusMapping.findFirst({
      where: { kiotvietStatus: snapshot.statusValue, isActive: true },
    });
    await this.prisma.$transaction(async (tx) => {
      await tx.kiotvietOrderLink.update({
        where: { orderId },
        data: {
          lastKvStatus: snapshot.statusValue,
          lastSyncedAt: new Date(),
          lastSourceModifiedAt: sourceModifiedAt,
        },
      });
      if (!mapping || mapping.orderStatus === local.status) return;
      // Return processing must not move a delivered order backwards.
      if (local.status === 'DELIVERED' && mapping.orderStatus !== 'DELIVERED')
        return;
      await tx.order.update({
        where: { id: orderId, version: local.version },
        data: { status: mapping.orderStatus, version: { increment: 1 } },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: local.status,
          toStatus: mapping.orderStatus,
          source: StatusSource.KIOTVIET,
          note: `Đồng bộ trạng thái KiotViet ${snapshot.statusValue}`,
        },
      });
    });
    return mapping ? 'UPDATED' : 'UNMAPPED';
  }

  private sameOrder(
    candidate: KiotVietOrderSnapshot,
    request: KiotVietOrderRequest,
  ): boolean {
    if (
      candidate.branchId !== request.branchId ||
      candidate.description !== request.description ||
      Number(candidate.total) !== this.requestTotal(request)
    ) {
      return false;
    }
    const expected = new Map(
      request.orderDetails.map((line) => [
        `${line.productId}:${line.productCode}`,
        line.quantity,
      ]),
    );
    const actual = candidate.orderDetails ?? [];
    return (
      actual.length === expected.size &&
      actual.every(
        (line) =>
          expected.get(`${line.productId}:${line.productCode}`) ===
          line.quantity,
      )
    );
  }

  private async findMatchingOrder(
    request: KiotVietOrderRequest,
    from: Date,
    to: Date,
    currentItem: number,
  ): Promise<KiotVietOrderSnapshot | null> {
    const pageSize = 100;
    const page = await this.client.get<KiotVietPage<KiotVietOrderSnapshot>>(
      KIOT_ENDPOINTS.orders,
      {
        branchIds: request.branchId,
        fromPurchaseDate: from.toISOString(),
        toPurchaseDate: to.toISOString(),
        includePayment: true,
        pageSize,
        currentItem,
      },
    );
    const candidate = page.data.find((item) => this.sameOrder(item, request));
    if (candidate) return candidate;
    const nextItem = currentItem + page.data.length;
    if (page.data.length === 0 || nextItem >= page.total) return null;
    return this.findMatchingOrder(request, from, to, nextItem);
  }

  private requestTotal(request: KiotVietOrderRequest): number {
    const goods = request.orderDetails.reduce(
      (sum, line) => sum + line.price * line.quantity - (line.discount ?? 0),
      0,
    );
    return goods + request.orderDelivery.price - request.discount;
  }

  private sourceModifiedAt(snapshot: KiotVietOrderSnapshot): Date | null {
    const raw = snapshot.modifiedDate ?? snapshot.createdDate;
    if (!raw) return null;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  }
}
