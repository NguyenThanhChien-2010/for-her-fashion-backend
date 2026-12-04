import { ProductStatus, SyncState } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import type { VariantAvailability } from '../products/variants/variant.types';
import { productImagesQuery, toProductImage } from '../products/product-image.mapper';

export const cartVariantSelect = {
  id: true,
  sku: true,
  price: true,
  isActive: true,
  colorDisplayLabel: true,
  sizeDisplayLabel: true,
  color: { select: { id: true, name: true, hex: true } },
  size: { select: { code: true, name: true } },
  inventory: { select: { quantity: true, syncStatus: true } },
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      price: true,
      discountPercent: true,
      images: productImagesQuery,
    },
  },
} satisfies Prisma.ProductVariantSelect;

export const cartItemSelect = {
  id: true,
  quantity: true,
  selected: true,
  variant: { select: cartVariantSelect },
} satisfies Prisma.CartItemSelect;

type CartItemRecord = Prisma.CartItemGetPayload<{
  select: typeof cartItemSelect;
}>;

export function toCartItem({
  id,
  quantity,
  selected,
  variant,
}: CartItemRecord) {
  const { color, size, inventory, product } = variant;
  const sellable = variant.isActive && product.status === ProductStatus.ACTIVE;
  const stockConfirmed = inventory?.syncStatus === SyncState.CONFIRMED;
  const availableQuantity =
    sellable && stockConfirmed ? Math.max(0, inventory.quantity) : 0;

  let availability: VariantAvailability = 'AVAILABLE';
  let ineligibleReason: string | null = null;
  if (!sellable) {
    availability = 'UNAVAILABLE';
    ineligibleReason = 'Sản phẩm hoặc biến thể không còn được bán.';
  } else if (!stockConfirmed) {
    availability = 'UNAVAILABLE';
    ineligibleReason = 'Tồn kho của biến thể chưa được xác nhận.';
  } else if (availableQuantity === 0) {
    availability = 'OUT_OF_STOCK';
    ineligibleReason = 'Biến thể đã hết hàng.';
  } else if (quantity > availableQuantity) {
    ineligibleReason = 'Số lượng yêu cầu vượt quá tồn bán hiện tại.';
  }

  const originalUnitPrice = Number(variant.price ?? product.price);
  const unitPrice = Math.round(
    (originalUnitPrice * (100 - product.discountPercent)) / 100,
  );

  return {
    id: String(id),
    variantId: String(variant.id),
    productId: String(product.id),
    productName: product.name,
    slug: product.slug,
    images: product.images.map(toProductImage),
    color: {
      id: String(color.id),
      name: variant.colorDisplayLabel ?? color.name,
      hex: color.hex,
    },
    size: { code: size.code, label: variant.sizeDisplayLabel ?? size.name },
    sku: variant.sku,
    quantity,
    selected,
    originalUnitPrice,
    discountPercent: product.discountPercent,
    unitPrice,
    lineTotal: unitPrice * quantity,
    availableQuantity,
    availability,
    eligible: ineligibleReason === null,
    ineligibleReason,
  };
}
