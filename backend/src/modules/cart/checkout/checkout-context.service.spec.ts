import {
  ConflictException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ProductStatus, SyncState } from "@prisma/client";

import { IdempotencyService } from "../../../common/services/idempotency.service";
import { CheckoutContextService } from "./checkout-context.service";

function variant(quantity = 5) {
  return {
    id: 2,
    sku: "AD10005DOM",
    price: 350_000,
    isActive: true,
    colorDisplayLabel: null,
    sizeDisplayLabel: null,
    color: { id: 2, name: "Đỏ", hex: "#C62828" },
    size: { code: "M", name: "M" },
    inventory: { quantity, syncStatus: SyncState.CONFIRMED },
    product: {
      id: 1,
      name: "Áo dài Mộc Tâm",
      slug: "ao-dai-moc-tam",
      status: ProductStatus.ACTIVE,
      price: 350_000,
      discountPercent: 0,
      images: [],
    },
  };
}

function serviceWith(tx: Record<string, unknown>) {
  const idempotency = {
    execute: jest.fn(
      async (_subject, _key, _scope, callback) => (await callback(tx)).data,
    ),
  } as unknown as IdempotencyService;
  return new CheckoutContextService(idempotency);
}

describe("CheckoutContextService", () => {
  it("rejects checkout when no cart item is selected", async () => {
    const service = serviceWith({
      cartItem: { findMany: jest.fn().mockResolvedValue([]) },
    });
    await expect(
      service.createFromCart(7, "checkout-key-0001"),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it("creates a buy-now snapshot using server product data", async () => {
    const tx = {
      productVariant: { findFirst: jest.fn().mockResolvedValue(variant()) },
      checkoutContext: {
        create: jest
          .fn()
          .mockResolvedValue({
            id: 9,
            expiresAt: new Date("2026-12-04T10:30:00Z"),
          }),
      },
    };
    const service = serviceWith(tx);

    await expect(
      service.createBuyNow(7, "checkout-key-0002", {
        variantId: "2",
        quantity: 2,
      }),
    ).resolves.toMatchObject({
      id: "9",
      source: "BUY_NOW",
      items: [
        expect.objectContaining({
          variantId: "2",
          quantity: 2,
          unitPrice: 350_000,
        }),
      ],
    });
  });

  it("rejects buy-now quantity above confirmed stock", async () => {
    const tx = {
      productVariant: { findFirst: jest.fn().mockResolvedValue(variant(1)) },
      checkoutContext: { create: jest.fn() },
    };
    const service = serviceWith(tx);

    await expect(
      service.createBuyNow(7, "checkout-key-0003", {
        variantId: "2",
        quantity: 2,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.checkoutContext.create).not.toHaveBeenCalled();
  });
});
