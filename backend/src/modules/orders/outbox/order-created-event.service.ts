import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { DeliveryStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import type { PersistedOrder } from '../persistence/order-persistence.service';

/** Only call once within the original order-creation transaction.
 * EventOutbox has no uniqueness constraint; idempotency is enforced by the
 * surrounding order-creation transaction, not by this service.
 */
@Injectable()
export class OrderCreatedEventService {
  async record(tx: Prisma.TransactionClient, order: Readonly<PersistedOrder>) {
    if (!Number.isSafeInteger(order.id) || order.id <= 0 || order.id > 2147483647 ||
        order.version !== 1 || order.paymentStatus !== PaymentStatus.UNPAID ||
        order.deliveryStatus !== DeliveryStatus.NOT_SHIPPED ||
        !((order.paymentMethod === PaymentMethod.COD &&
           order.status === 'AWAITING_CONFIRMATION' && order.paymentExpiresAt === null) ||
          (order.paymentMethod === PaymentMethod.MOMO &&
           order.status === 'AWAITING_PAYMENT' &&
           order.paymentExpiresAt instanceof Date &&
           Number.isFinite(order.paymentExpiresAt.getTime())))) {
      throw new InternalServerErrorException('Inconsistent OrderCreated event data.');
    }
    return tx.eventOutbox.create({
      data: {
        eventType: 'OrderCreated',
        aggregateType: 'Order',
        aggregateId: String(order.id),
        payload: { orderId: String(order.id), paymentMethod: order.paymentMethod },
      },
    });
  }
}
