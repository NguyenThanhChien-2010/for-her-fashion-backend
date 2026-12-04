import type { Voucher } from '@prisma/client';

export const VOUCHER_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;
export const MAX_VND_AMOUNT = 999_999_999_999;

export const VOUCHER_STATUSES = [
  'UPCOMING',
  'ACTIVE',
  'EXPIRED',
  'INACTIVE',
] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export const VOUCHER_SORT_COLUMNS = {
  code: 'code',
  percent: 'discountValue',
  minSubtotal: 'minOrderAmount',
  maxDiscountAmount: 'maxDiscount',
  startsAt: 'startsAt',
  endsAt: 'endsAt',
  createdAt: 'createdAt',
} as const;

export function normalizeVoucherCode(code: string): string {
  return code.trim().replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

export function getVoucherStatus(
  voucher: Pick<Voucher, 'isActive' | 'startsAt' | 'endsAt'>,
  now: Date,
): VoucherStatus {
  if (!voucher.isActive) return 'INACTIVE';
  if (now < voucher.startsAt) return 'UPCOMING';
  return now < voucher.endsAt ? 'ACTIVE' : 'EXPIRED';
}

export function getVoucherCap(voucher: Pick<Voucher, 'maxDiscount'>): number {
  // Mã cũ không có trần vẫn áp dụng được đến giới hạn tiền hàng của hệ thống.
  return Number(voucher.maxDiscount ?? MAX_VND_AMOUNT);
}

export function toVoucherResponse(voucher: Voucher, now: Date) {
  return {
    id: String(voucher.id),
    code: voucher.code,
    percent: Number(voucher.discountValue),
    maxDiscountAmount: getVoucherCap(voucher),
    minSubtotal: Number(voucher.minOrderAmount),
    startsAt: voucher.startsAt.toISOString(),
    endsAt: voucher.endsAt.toISOString(),
    isActive: voucher.isActive,
    status: getVoucherStatus(voucher, now),
    version: voucher.version,
  };
}
