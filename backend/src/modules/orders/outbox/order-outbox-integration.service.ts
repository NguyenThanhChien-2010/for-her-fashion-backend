import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { DeliveryStatus, PaymentMethod, PaymentStatus, SyncType } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { KiotVietOutboxService } from '../../kiotviet/sync/kiotviet-outbox.service';
import type { PersistedOrder } from '../persistence/order-persistence.service';

export function orderPushKey(orderId: number): string {
  if (!Number.isSafeInteger(orderId) || orderId <= 0 || orderId > 2147483647) {
    throw new InternalServerErrorException('Invalid order ID for outbox.');
  }
  return `M08-PUSH-ORDER-${orderId}`;
}

export type OrderOutboxResult =
  | { kind: 'KIOTVIET_QUEUED'; outboxId: number }
  | { kind: 'AWAITING_PAYMENT' };

@Injectable()
export class OrderOutboxIntegrationService {
  constructor(private readonly outbox: KiotVietOutboxService) {}

  // Invoke only in the original order creation transaction, after promotion.
  // The caller must not repeat this stage on an idempotency replay.
  async enqueueForNewOrder(
    tx: Prisma.TransactionClient,
    order: Readonly<PersistedOrder>,
  ): Promise<OrderOutboxResult> {
    const idempotencyKey = orderPushKey(order.id);
    if (
      order.paymentStatus !== PaymentStatus.UNPAID ||
      order.deliveryStatus !== DeliveryStatus.NOT_SHIPPED ||
      order.version !== 1
    ) {
      return this.invalid();
    }
    if (order.paymentMethod === PaymentMethod.MOMO) {
      if (order.status !== 'AWAITING_PAYMENT' ||
        !(order.paymentExpiresAt instanceof Date) ||
        !Number.isFinite(order.paymentExpiresAt.getTime())) {
        return this.invalid();
      }
      return { kind: 'AWAITING_PAYMENT' };
    }
    if (order.paymentMethod !== PaymentMethod.COD ||
      order.status !== 'AWAITING_CONFIRMATION' || order.paymentExpiresAt !== null) {
      return this.invalid();
    }
    const row = await this.outbox.enqueue(tx, {
      orderId: order.id,
      type: SyncType.PUSH_ORDER,
      payload: { orderId: String(order.id) },
      idempotencyKey,
    });
    if (!Number.isSafeInteger(row.id) || row.id <= 0 ||
      row.orderId !== order.id || row.type !== SyncType.PUSH_ORDER ||
      row.idempotencyKey !== idempotencyKey) {
      return this.invalid();
    }
    return { kind: 'KIOTVIET_QUEUED', outboxId: row.id };
  }

  private invalid(): never {
    throw new InternalServerErrorException('Inconsistent order outbox data.');
  }
}
