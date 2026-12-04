import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { IdempotencyService } from "../../common/services/idempotency.service";
import { PrismaService } from "../prisma/prisma.service";
import { BannersService } from "./banners.service";

const bannerRow = {
  id: 1,
  fileId: 10,
  buttonText: null,
  linkUrl: null,
  position: "HOME_HERO" as const,
  sortOrder: 0,
  isActive: true,
  createdAt: new Date("2026-12-03T08:30:00.000Z"),
  updatedAt: new Date("2026-12-03T08:30:00.000Z"),
  file: { storageKey: "home-hero.jpg" },
};

describe("BannersService", () => {
  it("returns active public banners with imageUrl", async () => {
    const prisma = {
      banner: { findMany: jest.fn().mockResolvedValue([bannerRow]) },
    } as unknown as PrismaService;
    const service = new BannersService(prisma, {} as IdempotencyService);

    await expect(
      service.listPublic({ position: "HOME_HERO" }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: "1",
        fileId: "10",
        imageUrl: "/uploads/home-hero.jpg",
        position: "HOME_HERO",
      }),
    ]);
    expect(prisma.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: true, position: "HOME_HERO" },
      }),
    );
  });

  it("creates a banner only from a BANNER upload and records audit data", async () => {
    const transaction = {
      file: { findUnique: jest.fn().mockResolvedValue({ purpose: "BANNER" }) },
      banner: { create: jest.fn().mockResolvedValue(bannerRow) },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 1n }) },
    };
    const idempotency = {
      execute: jest.fn(
        async (
          _subject: string,
          _key: string,
          _scope: string,
          callback: (tx: typeof transaction) => Promise<{ data: unknown }>,
        ) => (await callback(transaction)).data,
      ),
    } as unknown as IdempotencyService;
    const service = new BannersService({} as PrismaService, idempotency);

    await expect(
      service.create(
        { fileId: "10", position: "HOME_HERO" },
        "banner-create-key-0001",
        { id: "2", role: UserRole.ADMIN },
      ),
    ).resolves.toEqual(
      expect.objectContaining({ id: "1", imageUrl: "/uploads/home-hero.jpg" }),
    );
    expect(transaction.file.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 10 } }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("rejects an upload that was not created for BANNER purpose", async () => {
    const transaction = {
      file: { findUnique: jest.fn().mockResolvedValue({ purpose: "PRODUCT" }) },
      banner: { create: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const idempotency = {
      execute: jest.fn(async (_subject, _key, _scope, callback) =>
        callback(transaction),
      ),
    } as unknown as IdempotencyService;
    const service = new BannersService({} as PrismaService, idempotency);

    await expect(
      service.create(
        { fileId: "10", position: "HOME_HERO" },
        "banner-create-key-0002",
        { id: "2", role: UserRole.ADMIN },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.banner.create).not.toHaveBeenCalled();
  });

  it("normalizes optional text and writes before/after audit data when updating", async () => {
    const updated = {
      ...bannerRow,
      buttonText: "Khám phá",
      linkUrl: null,
      updatedAt: new Date("2026-12-04T08:30:00.000Z"),
    };
    const transaction = {
      banner: {
        findUnique: jest.fn().mockResolvedValue(bannerRow),
        update: jest.fn().mockResolvedValue(updated),
      },
      file: { findUnique: jest.fn() },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 2 }) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new BannersService(prisma, {} as IdempotencyService);

    await expect(
      service.update(
        "1",
        { buttonText: "  Khám phá  ", linkUrl: "   " },
        { id: "2", role: UserRole.STAFF },
      ),
    ).resolves.toMatchObject({ buttonText: "Khám phá", linkUrl: null });
    expect(transaction.banner.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          buttonText: "Khám phá",
          linkUrl: null,
        }),
      }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "BANNER_UPDATE",
          entityId: "1",
        }),
      }),
    );
  });

  it("rejects an empty patch and prevents STAFF from deleting banners", async () => {
    const service = new BannersService(
      {} as PrismaService,
      {} as IdempotencyService,
    );
    await expect(
      service.update("1", {}, { id: "2", role: UserRole.STAFF }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.remove("1", { id: "2", role: UserRole.STAFF }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("allows ADMIN to delete and records the previous banner snapshot", async () => {
    const transaction = {
      banner: {
        findUnique: jest.fn().mockResolvedValue(bannerRow),
        delete: jest.fn().mockResolvedValue(bannerRow),
      },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 3 }) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new BannersService(prisma, {} as IdempotencyService);

    await expect(
      service.remove("1", { id: "2", role: UserRole.ADMIN }),
    ).resolves.toBeUndefined();
    expect(transaction.banner.delete).toHaveBeenCalledWith({
      where: { id: 1 },
    });
    expect(transaction.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "BANNER_DELETE",
          entityId: "1",
        }),
      }),
    );
  });
});
