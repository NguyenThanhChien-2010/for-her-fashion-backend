import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';

import { PromotionType } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../../common/errors/api-error';

import {
  CheckoutPromotionService,
} from '../../checkout/checkout-promotion.service';

import type {
  CheckoutPromotionResult,
} from '../../checkout/checkout-promotion.service';

import {
  calculateQuoteTotals,
} from '../../checkout/checkout-quote.service';

import type {
  ValidatedOrderSnapshot,
} from '../snapshot/order-snapshot.types';

import type {
  PreparedOrderCheckout,
} from './order-price-revalidation.service';

export interface RevalidatedOrderPromotion {
  promotion: CheckoutPromotionResult;
  totals: ReturnType<typeof calculateQuoteTotals>;
}

@Injectable()
export class OrderPromotionRevalidationService {
  constructor(
    private readonly promotions: CheckoutPromotionService,
  ) {}

  async revalidate(
    tx: Prisma.TransactionClient,
    userId: number,
    prepared: PreparedOrderCheckout,
    snapshot: ValidatedOrderSnapshot,
  ): Promise<RevalidatedOrderPromotion> {
    const expected = snapshot.promotion;

    // Never accept a quote awaiting verification.
    if (expected.requiresVerification !== false) {
      return this.verificationRequired();
    }

    if (
      prepared.source !== expected.source
    ) {
      return this.conflict('source');
    }

    if (
      prepared.expiresAt.getTime() <= Date.now()
    ) {
      return this.conflict('expiresAt');
    }

    if (
      prepared.merchandiseSubtotal !==
      snapshot.merchandiseSubtotal
    ) {
      return this.conflict(
        'merchandiseSubtotal',
      );
    }

    let current: CheckoutPromotionResult;

    try {
      current = await this.promotions.evaluate(
        {
          promotionType: expected.promotionType,
          voucherCode: expected.voucherCode,
        },
        prepared.merchandiseSubtotal,
        tx,
        {
          userId,
          lines: prepared.items,
        },
      );
    } catch (error) {
      // A previously valid promotion may no longer
      // satisfy the current business conditions.
      if (
        error instanceof UnprocessableEntityException
      ) {
        return this.conflict(
          'promotion',
        );
      }

      // Preserve infrastructure errors and other
      // exceptions from the existing services.
      throw error;
    }

    if (current.requiresVerification !== false) {
      return this.verificationRequired();
    }

    if (
      current.promotionType !==
      expected.promotionType
    ) {
      return this.conflict(
        'promotionType',
      );
    }

    if (
      current.promotionPercent !==
      expected.promotionPercent
    ) {
      return this.conflict(
        'promotionPercent',
      );
    }

    if (
      current.discountAmount !==
      expected.promotionDiscount
    ) {
      return this.conflict(
        'promotionDiscount',
      );
    }

    if (
      current.voucherCode !==
      expected.voucherCode
    ) {
      return this.conflict(
        'voucherCode',
      );
    }

    // Voucher metadata must remain unchanged.
    if (
      current.voucherId !==
      expected.voucherId
    ) {
      return this.conflict(
        'voucherId',
      );
    }

    if (
      current.voucherVersion !==
      expected.voucherVersion
    ) {
      return this.conflict(
        'voucherVersion',
      );
    }

    // Membership metadata must remain unchanged.
    if (
      current.membershipTier !==
      expected.membershipTier
    ) {
      return this.conflict(
        'membershipTier',
      );
    }

    if (
      current.membershipPolicyVersion !==
      expected.membershipPolicyVersion
    ) {
      return this.conflict(
        'membershipPolicyVersion',
      );
    }

    if (
      current.memberProfileId !==
      expected.memberProfileId
    ) {
      return this.conflict(
        'memberProfileId',
      );
    }

    if (
      current.birthdayYear !==
      expected.birthdayYear
    ) {
      return this.conflict(
        'birthdayYear',
      );
    }

    // Defensive invariant for birthday placement.
    // Actual source verification remains owned
    // by the M08/M09 integration.
    if (
      current.promotionType ===
        PromotionType.BIRTHDAY &&
      (
        current.memberProfileId == null ||
        current.birthdayYear == null
      )
    ) {
      return this.verificationRequired();
    }

    let totals: ReturnType<
      typeof calculateQuoteTotals
    >;

    try {
      totals = calculateQuoteTotals(
        prepared.items,
        current.discountAmount,
      );
    } catch (error) {
      if (
        error instanceof UnprocessableEntityException
      ) {
        return this.conflict('totals');
      }

      throw error;
    }

    const fields = [
      'subtotal',
      'merchandiseSubtotal',
      'discountAmount',
      'shippingFee',
      'totalAmount',
    ] as const;

    for (const field of fields) {
      if (totals[field] !== snapshot[field]) {
        return this.conflict(field);
      }
    }

    // Recheck expiration after asynchronous
    // promotion evaluation.
    if (
      prepared.expiresAt.getTime() <= Date.now()
    ) {
      return this.conflict('expiresAt');
    }

    // Evaluation only.
    // No order creation, birthday reservation,
    // inventory deduction or outbox writes.
    return {
      promotion: current,
      totals,
    };
  }

  private verificationRequired(): never {
    throw new UnprocessableEntityException(
      apiErrorPayload(
        ErrorCode.BUSINESS_RULE_VIOLATION,
        'Ưu đãi đang chờ xác minh. Vui lòng tạo báo giá mới.',
      ),
    );
  }

  private conflict(field: string): never {
    throw new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        'Điều kiện ưu đãi hoặc tổng tiền đã thay đổi. Vui lòng tạo báo giá mới.',
        [
          {
            field,
            message: 'Điều kiện ưu đãi không còn phù hợp với báo giá.',
          },
        ],
      ),
    );
  }
}
