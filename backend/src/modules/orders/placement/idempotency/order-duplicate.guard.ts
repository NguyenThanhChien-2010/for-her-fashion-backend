import {
  ConflictException,
  Injectable,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../../common/errors/api-error';

@Injectable()
export class OrderDuplicateGuard {
  /**
   * Run only inside the Common Idempotency callback.
   *
   * The caller must supply the authenticated customer ID
   * and the validated idempotency key from order identity.
   *
   * A completed idempotent replay must bypass this guard.
   */
  async assertNotExists(
    tx: Prisma.TransactionClient,
    userId: number,
    key: string,
  ): Promise<void> {
    const existingOrder = await tx.order.findFirst({
      where: {
        userId,
        idempotencyKey: key,
      },
      select: {
        id: true,
      },
    });

    // An order can outlive the common idempotency record.
    // Without the original request hash and response,
    // never reconstruct an unverified replay.
    if (existingOrder !== null) {
      throw new ConflictException(
        apiErrorPayload(
          ErrorCode.CONFLICT,
          'Yêu cầu đặt hàng này đã được sử dụng để tạo đơn hàng.',
        ),
      );
    }

    // Read-only pre-check.
    // Database unique constraints remain authoritative
    // when concurrent requests attempt to persist orders.
  }
}
