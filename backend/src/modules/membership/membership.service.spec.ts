import { Prisma, SyncState, UserRole, LoyaltyEntryType } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { MembershipPolicyService } from "./membership-policy.service";
import { MembershipService } from "./membership.service";

const policy = {
  version: 3,
  birthdayWindowDaysBefore: 15,
  birthdayWindowDaysAfter: 15,
  unrankedBirthdayThreshold: 3_000_000,
  unrankedBirthdayDiscountPercent: 10,
  inactivityDowngradeEnabled: false as const,
  tiers: [
    {
      tier: "LOYAL" as const,
      threshold: 10_000_000,
      regularDiscountPercent: 5,
      birthdayDiscountPercent: 10,
    },
    {
      tier: "VIP" as const,
      threshold: 20_000_000,
      regularDiscountPercent: 10,
      birthdayDiscountPercent: 15,
    },
    {
      tier: "SUPER_VIP" as const,
      threshold: 30_000_000,
      regularDiscountPercent: 15,
      birthdayDiscountPercent: 20,
    },
  ],
};

function serviceWith(tx: Record<string, unknown>, currentPolicy = policy) {
  const prisma = {
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
    ),
  } as unknown as PrismaService;
  const policies = {
    getCurrent: jest.fn().mockResolvedValue(currentPolicy),
  } as unknown as MembershipPolicyService;
  return { service: new MembershipService(prisma, policies), policies };
}

describe("MembershipService", () => {
  it("returns UNRANKED while the KiotViet identity is not confirmed", async () => {
    const tx = {
      memberProfile: {
        findUnique: jest.fn().mockResolvedValue({
          sourceSyncStatus: SyncState.PENDING,
          verifiedPhone: null,
          sourceCustomerId: null,
        }),
      },
    };
    const { service, policies } = serviceWith(tx);

    await expect(service.getMine(7)).resolves.toEqual({
      tier: "UNRANKED",
      accumulatedRevenue: null,
      regularDiscountPercent: 0,
      birthdayDiscountPercent: 0,
      syncStatus: "PENDING",
    });
    expect(policies.getCurrent).not.toHaveBeenCalled();
  });

  it("returns confirmed accumulated revenue and policy discounts", async () => {
    const tx = {
      memberProfile: {
        findUnique: jest.fn().mockResolvedValue({
          sourceSyncStatus: SyncState.CONFIRMED,
          verifiedPhone: "0901234567",
          sourceCustomerId: "KV-123",
          totalSpent: new Prisma.Decimal(25_000_000),
          tier: { name: "VIP" },
        }),
      },
    };
    const { service } = serviceWith(tx);

    await expect(service.getMine(7)).resolves.toEqual({
      tier: "VIP",
      accumulatedRevenue: 25_000_000,
      regularDiscountPercent: 10,
      birthdayDiscountPercent: 15,
      syncStatus: "CONFIRMED",
    });
  });

  it("maps personal accrual history and pagination", async () => {
    const occurredAt = new Date("2026-12-01T08:00:00Z");
    const tx = {
      user: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 7, role: UserRole.CUSTOMER }),
      },
      memberProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 3,
          sourceSyncStatus: SyncState.CONFIRMED,
          verifiedPhone: "0901234567",
          sourceCustomerId: "KV-123",
        }),
      },
      loyaltyEntry: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 9,
            type: LoyaltyEntryType.EARN,
            sourceEventKey: "INVOICE:HD-001",
            sourceInvoiceId: "HD-001",
            sourceChannel: "ONLINE",
            spentDelta: new Prisma.Decimal(850_000),
            occurredAt,
          },
        ]),
      },
    };
    const { service } = serviceWith(tx);

    await expect(
      service.getMineHistory(7, { page: 1, limit: 20 }),
    ).resolves.toEqual({
      items: [
        {
          id: "9",
          type: "ACCRUAL",
          occurredAt,
          sourceInvoiceCode: "HD-001",
          sourceChannel: "ONLINE",
          amount: 850_000,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1 },
    });
  });
});
