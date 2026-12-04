import { NotFoundException } from "@nestjs/common";
import { Prisma, ProductStatus, SyncState } from "@prisma/client";

import { PrismaService } from "../../prisma/prisma.service";
import { WishlistService } from "./wishlist.service";

const product = {
  id: 1,
  name: "Áo dài Mộc Tâm",
  slug: "ao-dai-moc-tam",
  price: 350_000,
  discountPercent: 15,
  isNew: true,
  isBestSeller: false,
  status: ProductStatus.ACTIVE,
  images: [
    {
      fileId: 10,
      colorId: 2,
      sortOrder: 0,
      file: { storageKey: "product.jpg" },
    },
  ],
  variants: [
    {
      color: { id: 2, name: "Đỏ", hex: "#C62828" },
      inventory: { quantity: 3, syncStatus: SyncState.CONFIRMED },
    },
  ],
};

describe("WishlistService", () => {
  it("returns product labels, prices, image URL and color availability", async () => {
    const tx = {
      wishlistItem: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([{ product }]),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new WishlistService(prisma);

    await expect(service.listForUser(7, 1, 20)).resolves.toEqual({
      items: [
        expect.objectContaining({
          productId: "1",
          salePrice: 297_500,
          isNew: true,
          isBestSeller: false,
          availability: "AVAILABLE",
          images: [expect.objectContaining({ url: "/uploads/product.jpg" })],
          colors: [expect.objectContaining({ id: "2", available: true })],
        }),
      ],
      pagination: { page: 1, limit: 20, total: 1 },
    });
  });

  it("treats duplicate PUT as an idempotent add", async () => {
    const duplicate = Object.assign(new Error("duplicate"), { code: "P2002" });
    Object.setPrototypeOf(
      duplicate,
      Prisma.PrismaClientKnownRequestError.prototype,
    );
    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(product) },
      wishlistItem: { create: jest.fn().mockRejectedValue(duplicate) },
    } as unknown as PrismaService;
    const service = new WishlistService(prisma);

    await expect(service.add(7, 1)).resolves.toMatchObject({ productId: "1" });
  });

  it("does not add hidden or missing products", async () => {
    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const service = new WishlistService(prisma);

    await expect(service.add(7, 1)).rejects.toBeInstanceOf(NotFoundException);
  });
});
