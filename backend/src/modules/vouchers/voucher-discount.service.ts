import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { DiscountType, Prisma, PromotionType } from '@prisma/client';
import type { Voucher } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import { PrismaService } from '../prisma/prisma.service';
import {
  getVoucherCap,
  getVoucherStatus,
  MAX_VND_AMOUNT,
  normalizeVoucherCode,
  VOUCHER_CODE_PATTERN,
} from './voucher.rules';

export interface VoucherDiscountInput {
  code?: string | null;
  /** Tiền hàng đã tính ở server trước phí vận chuyển và trước ưu đãi của đơn. */
  merchandiseSubtotal: number;
  promotionType: PromotionType;
}

type VoucherTerms = Omit<Voucher, 'createdAt'>;
type LockedVoucher = Omit<VoucherTerms, 'isActive'> & {
  isActive: boolean | number;
};

function rejected(
  field: string,
  message: string,
): UnprocessableEntityException {
  return new UnprocessableEntityException(
    apiErrorPayload(ErrorCode.BUSINESS_RULE_VIOLATION, message, [
      { field, message },
    ]),
  );
}

@Injectable()
export class VoucherDiscountService {
  constructor(private readonly prisma: PrismaService) {}

  /** M06 truyền transaction khi chốt đơn để giữ nguyên điều kiện mã trong suốt giao dịch. */
  async evaluate(input: VoucherDiscountInput, tx?: Prisma.TransactionClient) {
    const { merchandiseSubtotal, promotionType } = input;
    if (promotionType !== PromotionType.VOUCHER) {
      throw rejected(
        'promotionType',
        'Chỉ áp dụng một loại ưu đãi cho mỗi đơn hàng.',
      );
    }
    if (
      !Number.isSafeInteger(merchandiseSubtotal) ||
      merchandiseSubtotal < 0 ||
      merchandiseSubtotal > MAX_VND_AMOUNT
    ) {
      throw rejected(
        'subtotal',
        'Tiền hàng phải là số nguyên VND trong phạm vi hỗ trợ.',
      );
    }

    const code =
      typeof input.code === 'string' ? normalizeVoucherCode(input.code) : '';
    if (!VOUCHER_CODE_PATTERN.test(code)) {
      throw rejected('voucherCode', 'Mã ưu đãi không hợp lệ.');
    }
    const voucher = tx
      ? await this.readLockedVoucher(tx, code)
      : await this.prisma.voucher.findUnique({ where: { code } });
    if (!voucher || voucher.discountType !== DiscountType.PERCENT) {
      throw rejected(
        'voucherCode',
        'Mã ưu đãi không tồn tại hoặc không được hỗ trợ.',
      );
    }
    if (getVoucherStatus(voucher, new Date()) !== 'ACTIVE') {
      throw rejected(
        'voucherCode',
        'Mã ưu đãi chưa đến hạn, đã hết hạn hoặc đã ngừng áp dụng.',
      );
    }
    if (voucher.minOrderAmount.greaterThan(merchandiseSubtotal)) {
      throw rejected(
        'voucherCode',
        'Tiền hàng chưa đạt mức tối thiểu để áp dụng mã.',
      );
    }
    const cap = getVoucherCap(voucher);
    if (
      cap <= 0 ||
      voucher.discountValue.lessThanOrEqualTo(0) ||
      voucher.discountValue.greaterThan(100)
    ) {
      throw rejected('voucherCode', 'Mức giảm của mã ưu đãi không hợp lệ.');
    }

    const percentageDiscount = voucher.discountValue
      .times(merchandiseSubtotal)
      .div(100);
    const discountAmount = Prisma.Decimal.min(
      percentageDiscount,
      cap,
      merchandiseSubtotal,
    )
      .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
      .toNumber();

    return {
      voucherId: voucher.id,
      voucherCode: voucher.code,
      voucherVersion: voucher.version,
      promotionType: PromotionType.VOUCHER,
      promotionPercent: voucher.discountValue.toNumber(),
      discountAmount,
    };
  }

  private async readLockedVoucher(
    tx: Prisma.TransactionClient,
    code: string,
  ): Promise<VoucherTerms | null> {
    // Đọc bản mới nhất kể cả khi transaction đã mở snapshot trước lúc Admin sửa mã.
    const [voucher] = await tx.$queryRaw<LockedVoucher[]>`
      SELECT id, code, version, discountType, discountValue, maxDiscount,
             minOrderAmount, startsAt, endsAt, isActive
      FROM vouchers WHERE code = ${code} FOR SHARE
    `;
    return voucher ? { ...voucher, isActive: Boolean(voucher.isActive) } : null;
  }
}
