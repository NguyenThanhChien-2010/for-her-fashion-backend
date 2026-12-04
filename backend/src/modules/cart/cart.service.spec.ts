import { ConflictException, NotFoundException } from "@nestjs/common";
import { ProductStatus, SyncState } from "@prisma/client";

import { IdempotencyService } from "../../common/services/idempotency.service";
import { PrismaService } from "../prisma/prisma.service";
import { CartService } from "./cart.service";

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    quantity: 2,
    selected: true,
    variant: {
      id: 21,
      sku: "AD10005DOM",
      price: 350_000,
      isActive: true,
      colorDisplayLabel: null,
      sizeDisplayLabel: null,
      color: { id: 2, name: "Đỏ", hex: "#C62828" },
      size: { code: "M", name: "M" },
      inventory: { quantity: 8, syncStatus: SyncState.CONFIRMED },
      product: {
        id: 31,
        name: "Áo dài Mộc Tâm",
        slug: "ao-dai-moc-tam",
        status: ProductStatus.ACTIVE,
        price: 350_000,
        discountPercent: 10,
        images: [
          {
            fileId: 10,
            colorId: 2,
            sortOrder: 0,
            file: { storageKey: "product.jpg" },
          },
        ],
      },
    },
    ...overrides,
  };
}

describe("CartService", () => {
  it("calculates selected subtotal, discount and line totals on the server", async () => {
    const prisma = {
      $transaction: jest.fn(
        async (callback: (tx: unknown) => Promise<unknown>) =>
          callback({
            cart: {
              findUnique: jest
                .fn()
                .mockResolvedValue({ id: 1, version: 3, items: [item()] }),
            },
          }),
      ),
    } as unknown as PrismaService;
    const service = new CartService(prisma, {} as IdempotencyService);

    await expect(service.getForUser(7)).resolves.toMatchObject({
      id: "1",
      version: 3,
      subtotal: 700_000,
      discountAmount: 70_000,
      totalAmount: 630_000,
      shippingFee: null,
      items: [
        expect.objectContaining({
          id: "11",
          unitPrice: 315_000,
          lineTotal: 630_000,
          eligible: true,
          images: [expect.objectContaining({ url: "/uploads/product.jpg" })],
        }),
      ],
    });
  });

  it("rejects a stale cart version before changing an item", async () => {
    const tx = {
      cart: { findUnique: jest.fn().mockResolvedValue({ id: 1, version: 4 }) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new CartService(prisma, {} as IdempotencyService);

    await expect(
      service.updateQuantity(7, 11, { version: 3, quantity: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects an item that does not belong to the authenticated cart", async () => {
    const tx = {
      cart: {
        findUnique: jest.fn().mockResolvedValue({ id: 1, version: 3 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      cartItem: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new CartService(prisma, {} as IdempotencyService);

    await expect(
      service.updateQuantity(7, 99, { version: 3, quantity: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
