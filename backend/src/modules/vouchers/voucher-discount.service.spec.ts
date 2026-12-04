import { UnprocessableEntityException } from "@nestjs/common";
import { DiscountType, Prisma, PromotionType } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { VoucherDiscountService } from "./voucher-discount.service";

function voucher(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: "FORHER10",
    version: 3,
    discountType: DiscountType.PERCENT,
    discountValue: new Prisma.Decimal(10),
    maxDiscount: new Prisma.Decimal(100_000),
    minOrderAmount: new Prisma.Decimal(500_000),
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() + 60_000),
    isActive: true,
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("VoucherDiscountService", () => {
  it("normalizes the code and caps a percentage discount", async () => {
    const prisma = {
      voucher: { findUnique: jest.fn().mockResolvedValue(voucher()) },
    } as unknown as PrismaService;
    const service = new VoucherDiscountService(prisma);

    await expect(
      service.evaluate({
        code: " forher10 ",
        merchandiseSubtotal: 2_000_000,
        promotionType: PromotionType.VOUCHER,
      }),
    ).resolves.toEqual({
      voucherId: 1,
      voucherCode: "FORHER10",
      voucherVersion: 3,
      promotionType: PromotionType.VOUCHER,
      promotionPercent: 10,
      discountAmount: 100_000,
    });
  });

  it("rejects a subtotal below the configured minimum", async () => {
    const prisma = {
      voucher: { findUnique: jest.fn().mockResolvedValue(voucher()) },
    } as unknown as PrismaService;
    const service = new VoucherDiscountService(prisma);

    await expect(
      service.evaluate({
        code: "FORHER10",
        merchandiseSubtotal: 499_999,
        promotionType: PromotionType.VOUCHER,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it("rejects an inactive or expired voucher", async () => {
    const prisma = {
      voucher: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            voucher({ isActive: false, endsAt: new Date(Date.now() - 1) }),
          ),
      },
    } as unknown as PrismaService;
    const service = new VoucherDiscountService(prisma);

    await expect(
      service.evaluate({
        code: "FORHER10",
        merchandiseSubtotal: 600_000,
        promotionType: PromotionType.VOUCHER,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });
});
