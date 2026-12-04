import { ConflictException } from "@nestjs/common";
import { DiscountType, Prisma } from "@prisma/client";

import { IdempotencyService } from "../../../common/services/idempotency.service";
import { PrismaService } from "../../prisma/prisma.service";
import { AdminVouchersService } from "./admin-vouchers.service";

function voucher(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: "FORHER10",
    version: 3,
    discountType: DiscountType.PERCENT,
    discountValue: new Prisma.Decimal(10),
    maxDiscount: new Prisma.Decimal(100_000),
    minOrderAmount: new Prisma.Decimal(500_000),
    startsAt: new Date("2026-11-25T00:00:00Z"),
    endsAt: new Date("2027-12-25T23:59:00Z"),
    isActive: true,
    createdAt: new Date("2026-11-20T00:00:00Z"),
    updatedAt: new Date("2026-11-20T00:00:00Z"),
    ...overrides,
  };
}

describe("AdminVouchersService", () => {
  it("returns paginated voucher fields used by the M05 contract", async () => {
    const tx = {
      voucher: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([voucher()]),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new AdminVouchersService(prisma, {} as IdempotencyService);

    await expect(service.list({ page: 1, limit: 20 })).resolves.toMatchObject({
      items: [
        expect.objectContaining({
          id: "1",
          code: "FORHER10",
          percent: 10,
          maxDiscountAmount: 100_000,
          minSubtotal: 500_000,
          version: 3,
        }),
      ],
      pagination: { page: 1, limit: 20, total: 1 },
    });
  });

  it("rejects a stale version before updating a voucher", async () => {
    const tx = {
      voucher: {
        findUnique: jest.fn().mockResolvedValue(voucher({ version: 4 })),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new AdminVouchersService(prisma, {} as IdempotencyService);

    await expect(
      service.update(9, 1, { version: 3, percent: 15 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("does not delete a voucher referenced by an order", async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 1 }]),
      voucher: { findUnique: jest.fn().mockResolvedValue(voucher()) },
      order: { findFirst: jest.fn().mockResolvedValue({ id: 99 }) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new AdminVouchersService(prisma, {} as IdempotencyService);

    await expect(service.remove(9, 1, '"3"')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
