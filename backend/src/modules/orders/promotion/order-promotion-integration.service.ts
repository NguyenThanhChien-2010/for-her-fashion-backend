import {
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  BirthdayUsageStatus,
  PromotionType,
} from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  MembershipBenefitsService,
} from '../../membership/membership-benefits.service';

import type {
  BirthdaySourceVerification,
} from '../../membership/membership-benefits.service';

import type {
  OrderPlacementTransactionContext,
} from '../placement/order-placement-application.service';

import type {
  PersistedOrder,
} from '../persistence/order-persistence.service';

export type OrderPromotionIntegrationResult =
  | {
      kind: 'NO_RESERVATION';
    }
  | {
      kind: 'BIRTHDAY_HELD';
      usageId: number;
    };

@Injectable()
export class OrderPromotionIntegrationService {
  constructor(
    private readonly membership: MembershipBenefitsService,
  ) {}

  /**
   * Internal promotion integration stage.
   *
   * Source verification must originate from trusted
   * server-side M08 integration, never customer input.
   *
   * All writes belong to the caller's transaction.
   */
  async apply(
    context: Readonly<OrderPlacementTransactionContext>,
    order: Readonly<PersistedOrder>,
    verification?: Readonly<BirthdaySourceVerification>,
  ): Promise<OrderPromotionIntegrationResult> {
    const { tx, placement } = context;

    const {
      snapshot,
      financial,
      revalidatedPromotion,
    } = placement;

    const expected = snapshot.promotion;
    const current = revalidatedPromotion.promotion;

    if (
      !Number.isSafeInteger(order.id) ||
      order.id <= 0 ||
      order.userId !== placement.userId ||
      order.checkoutQuoteId !== placement.quoteId ||
      order.promotionType !== expected.promotionType ||
      current.promotionType !== expected.promotionType ||
      current.requiresVerification !== false ||
      expected.requiresVerification !== false ||
      current.promotionPercent !== expected.promotionPercent ||
      current.discountAmount !== financial.promotionDiscountAmount ||
      expected.promotionDiscount !== financial.promotionDiscountAmount ||
      !order.discountAmount.eq(financial.discountAmount) ||
      !order.total.eq(financial.totalAmount) ||
      !order.promotionPercent?.eq(expected.promotionPercent)
    ) {
      return this.invalidData();
    }

    switch (expected.promotionType) {
      case PromotionType.NONE:
        if (
          financial.promotionDiscountAmount !== 0 ||
          order.voucherId !== null ||
          order.voucherCode !== null ||
          order.membershipTierName !== null ||
          order.membershipPolicyVersion !== null
        ) {
          return this.invalidData();
        }

        return {
          kind: 'NO_RESERVATION',
        };

      case PromotionType.VOUCHER:
        if (
          expected.voucherId == null ||
          expected.voucherCode == null ||
          expected.voucherVersion == null ||
          order.voucherId !== expected.voucherId ||
          order.voucherCode !== expected.voucherCode ||
          current.voucherId !== expected.voucherId ||
          current.voucherCode !== expected.voucherCode ||
          current.voucherVersion !== expected.voucherVersion ||
          order.membershipTierName !== null ||
          order.membershipPolicyVersion !== null
        ) {
          return this.invalidData();
        }

        return {
          kind: 'NO_RESERVATION',
        };

      case PromotionType.MEMBER:
      case PromotionType.BIRTHDAY:
        if (
          expected.membershipTier == null ||
          expected.membershipPolicyVersion == null ||
          expected.memberProfileId == null ||
          order.membershipTierName !== expected.membershipTier ||
          order.membershipPolicyVersion !== expected.membershipPolicyVersion ||
          current.membershipTier !== expected.membershipTier ||
          current.membershipPolicyVersion !== expected.membershipPolicyVersion ||
          current.memberProfileId !== expected.memberProfileId ||
          order.voucherId !== null ||
          order.voucherCode !== null
        ) {
          return this.invalidData();
        }

        break;

      default:
        return this.invalidData();
    }

    if (expected.promotionType === PromotionType.MEMBER) {
      return {
        kind: 'NO_RESERVATION',
      };
    }

    // BIRTHDAY requires trusted source evidence.
    if (
      expected.birthdayYear == null ||
      current.birthdayYear !== expected.birthdayYear
    ) {
      return this.invalidData();
    }

    if (
      !verification ||
      verification.status !== 'CLEAR' ||
      typeof verification.sourceCustomerId !== 'string' ||
      verification.sourceCustomerId.trim() === '' ||
      verification.birthdayYear !== expected.birthdayYear
    ) {
      return this.reject(
        'Ưu đãi sinh nhật chưa được xác minh đầy đủ.',
        'birthdayVerification',
      );
    }

    // Temporary compatibility guard.
    //
    // M09 currently compares Order.discountAmount
    // with the birthday-only discount.
    // Never change persisted financial data to bypass it.
    if (financial.productDiscountAmount !== 0) {
      return this.reject(
        'Chưa thể giữ lượt sinh nhật cho đơn có giảm giá sản phẩm.',
        'promotionDiscount',
      );
    }

    const usage = await this.membership.reserveBirthday(
      tx,
      order.id,
      {
        userId: placement.userId,
        promotionType: 'BIRTHDAY',
        hasVoucher: false,

        lines: snapshot.items.map((item) => ({
          quantity: item.quantity,
          originalUnitPrice: item.originalUnitPrice,
          unitPrice: item.unitPrice,
          discountPercent: item.discountPercent,
        })),

        birthdayVerification: {
          sourceCustomerId: verification.sourceCustomerId,
          birthdayYear: verification.birthdayYear,
          status: verification.status,
        },
      },
    );

    // Only accept a reservation for this exact order
    // and the verified membership cycle.
    if (
      !Number.isSafeInteger(usage.id) ||
      usage.id <= 0 ||
      usage.orderId !== order.id ||
      usage.profileId !== expected.memberProfileId ||
      usage.birthdayYear !== expected.birthdayYear ||
      usage.status !== BirthdayUsageStatus.HELD ||
      usage.activeSlot !== 1
    ) {
      return this.invalidData();
    }

    return {
      kind: 'BIRTHDAY_HELD',
      usageId: usage.id,
    };
  }

  private invalidData(): never {
    throw new InternalServerErrorException(
      'Inconsistent order promotion integration data.',
    );
  }

  private reject(
    message: string,
    field: string,
  ): never {
    throw new UnprocessableEntityException(
      apiErrorPayload(
        ErrorCode.BUSINESS_RULE_VIOLATION,
        message,
        [{ field, message }],
      ),
    );
  }
}
