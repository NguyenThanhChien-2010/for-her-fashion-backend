import {
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';

import { PromotionType } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  VoucherDiscountService,
} from '../../vouchers/voucher-discount.service';

import {
  MembershipBenefitsService,
} from '../../membership/membership-benefits.service';

import type {
  MembershipDiscountInput,
  MembershipDiscountResult,
} from '../../membership/membership-benefits.service';

import type {
  MembershipTierCode,
} from '../../membership/membership.rules';

import type {
  CheckoutQuoteDto,
} from './checkout-quote.dto';

export type CheckoutPromotionInput = Pick<
  CheckoutQuoteDto,
  'promotionType' | 'voucherCode'
>;

export interface CheckoutPromotionResult {
  promotionType: PromotionType;
  promotionPercent: number;
  discountAmount: number;
  requiresVerification: boolean;
  voucherCode: string | null;

  voucherId?: number;
  voucherVersion?: number;

  membershipTier?: MembershipTierCode;
  membershipPolicyVersion?: number;
  memberProfileId?: number | null;

  birthdayYear?: number | null;
}

@Injectable()
export class CheckoutPromotionService {
  constructor(
    private readonly vouchers: VoucherDiscountService,
    private readonly membership: MembershipBenefitsService,
  ) {}

  validateSelection(
    input: CheckoutPromotionInput,
  ): void {
    const hasVoucher =
      input.voucherCode != null &&
      input.voucherCode.trim() !== '';

    switch (input.promotionType) {
      case PromotionType.NONE:
        if (hasVoucher) {
          this.reject(
            'Không được gửi mã ưu đãi khi chọn NONE.',
          );
        }

        return;

      case PromotionType.VOUCHER:
        return;

      case PromotionType.MEMBER:
        if (hasVoucher) {
          this.reject(
            'Không được kết hợp mã ưu đãi với ưu đãi thành viên.',
          );
        }

        return;

      case PromotionType.BIRTHDAY:
        if (hasVoucher) {
          this.reject(
            'Không được kết hợp mã ưu đãi với ưu đãi sinh nhật.',
          );
        }

        return;

      default:
        this.reject(
          'Loại ưu đãi chưa được hỗ trợ ở giai đoạn này.',
        );
    }
  }

  async evaluate(
    input: CheckoutPromotionInput,
    merchandiseSubtotal: number,
    tx: Prisma.TransactionClient,
    context: Pick<
      MembershipDiscountInput,
      'userId' | 'lines'
    >,
  ): Promise<CheckoutPromotionResult> {
    this.validateSelection(input);

    // M05: Voucher promotion.
    if (input.promotionType === PromotionType.VOUCHER) {
      const voucher = await this.vouchers.evaluate(
        {
          code: input.voucherCode,

          merchandiseSubtotal,

          promotionType: PromotionType.VOUCHER,
        },

        tx,
      );

      return {
        promotionType: voucher.promotionType,

        promotionPercent: voucher.promotionPercent,

        discountAmount: voucher.discountAmount,

        requiresVerification: false,

        voucherCode: voucher.voucherCode,

        voucherId: voucher.voucherId,

        voucherVersion: voucher.voucherVersion,
      };
    }

    // M09: Regular membership promotion.
    if (input.promotionType === PromotionType.MEMBER) {
      const result = await this.membership.evaluate(
        {
          userId: context.userId,

          promotionType: 'MEMBER',

          lines: context.lines,

          hasVoucher: false,
        },

        tx,
      );

      if (!result.eligible) {
        if (
          result.reason === 'VERIFICATION_REQUIRED'
        ) {
          this.reject(
            'Hồ sơ thành viên chưa được xác minh.',
          );
        }

        if (
          result.reason === 'NO_FULL_PRICE_ITEMS'
        ) {
          this.reject(
            'Không có sản phẩm nguyên giá để áp dụng ưu đãi thành viên.',
          );
        }

        this.reject(
          'Không đủ điều kiện áp dụng ưu đãi thành viên.',
        );
      }

      return {
        promotionType: PromotionType.MEMBER,

        promotionPercent: result.discountPercent,

        discountAmount: result.discountAmount,

        requiresVerification:
          result.requiresVerification,

        voucherCode: null,

        membershipTier: result.tier,

        membershipPolicyVersion:
          result.policyVersion,

        memberProfileId: result.profileId,
      };
    }

    // M09: Birthday promotion.
    if (
      input.promotionType === PromotionType.BIRTHDAY
    ) {
      const result = await this.membership.evaluate(
        {
          userId: context.userId,

          promotionType: 'BIRTHDAY',

          lines: context.lines,

          hasVoucher: false,

          // Do not fabricate CLEAR verification.
          // M08 source verification will be
          // integrated in a later step.
        },

        tx,
      );

      return this.resolveBirthday(result);
    }

    // NONE promotion.
    return {
      promotionType: PromotionType.NONE,

      promotionPercent: 0,

      discountAmount: 0,

      requiresVerification: false,

      voucherCode: null,
    };
  }

  private resolveBirthday(
    result: MembershipDiscountResult,
  ): CheckoutPromotionResult {
    const base = {
      promotionType: PromotionType.BIRTHDAY,

      voucherCode: null,

      membershipTier: result.tier,

      membershipPolicyVersion:
        result.policyVersion,

      memberProfileId: result.profileId,

      birthdayYear: result.birthdayYear,
    };

    if (result.eligible) {
      if (
        result.requiresVerification ||
        result.profileId == null ||
        result.birthdayYear == null
      ) {
        return this.reject(
          'Kết quả xác minh ưu đãi sinh nhật không hợp lệ.',
        );
      }

      return {
        ...base,

        promotionPercent:
          result.discountPercent,

        discountAmount:
          result.discountAmount,

        requiresVerification: false,
      };
    }

    switch (result.reason) {
      case 'VERIFICATION_REQUIRED':
        if (
          result.profileId == null ||
          result.birthdayYear == null
        ) {
          return this.reject(
            'Hồ sơ thành viên hoặc ngày sinh chưa được xác minh.',
          );
        }

        // The birthday cycle is known,
        // but source verification is pending.
        //
        // Do not grant any birthday discount.
        // Do not reserve a birthday usage.
        return {
          ...base,

          promotionPercent: 0,

          discountAmount: 0,

          requiresVerification: true,
        };

      case 'OUTSIDE_BIRTHDAY_WINDOW':
        return this.reject(
          'Chưa đến hoặc đã hết thời gian áp dụng ưu đãi sinh nhật.',
        );

      case 'BIRTHDAY_ALREADY_CLAIMED':
        return this.reject(
          'Ưu đãi sinh nhật đã được sử dụng hoặc đang được giữ.',
        );

      case 'NO_FULL_PRICE_ITEMS':
        return this.reject(
          'Không có sản phẩm nguyên giá để áp dụng ưu đãi sinh nhật.',
        );

      case 'PROMOTION_NOT_STACKABLE':
        return this.reject(
          'Không được cộng dồn ưu đãi sinh nhật với ưu đãi khác.',
        );

      case 'NOT_ELIGIBLE':
      default:
        return this.reject(
          'Không đủ điều kiện áp dụng ưu đãi sinh nhật.',
        );
    }
  }

  private reject(message: string): never {
    throw new UnprocessableEntityException(
      apiErrorPayload(
        ErrorCode.BUSINESS_RULE_VIOLATION,

        message,
      ),
    );
  }
}