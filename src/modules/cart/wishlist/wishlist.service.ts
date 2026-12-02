import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus, SyncState } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../../common/errors/api-error';
import { PrismaService } from '../../prisma/prisma.service';
import type { VariantAvailability } from '../../products/variants/variant.types';

const productSelect = {
  id: true,
  name: true,
  slug: true,
  price: true,
  discountPercent: true,
  isNew: true,
  isBestSeller: true,
  status: true,
  images: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { fileId: true, colorId: true, sortOrder: true },
  },
  variants: {
    where: { isActive: true },
    orderBy: { colorId: 'asc' },
    select: {
      color: { select: { id: true, name: true, hex: true } },
      inventory: { select: { quantity: true, syncStatus: true } },
    },
  },
} satisfies Prisma.ProductSelect;

type WishlistProduct = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

export interface WishlistColor {
  id: string;
  name: string;
  hex: string | null;
  available: boolean;
}

@Injectable()
export class WishlistService {
  constructor(private readonly prisma: PrismaService) { }

  private toItem(product: WishlistProduct) {
    const variants =
      product.status === ProductStatus.ACTIVE ? product.variants : [];
    const colors = new Map<number, WishlistColor>();
    let availability: VariantAvailability = 'UNAVAILABLE';

    for (const { color, inventory } of variants) {
      const confirmed = inventory?.syncStatus === SyncState.CONFIRMED;
      const inStock = confirmed && inventory.quantity > 0;
      if (inStock) {
        availability = 'AVAILABLE';
      } else if (confirmed && availability === 'UNAVAILABLE') {
        availability = 'OUT_OF_STOCK';
      }

      colors.set(color.id, {
        id: String(color.id),
        name: color.name,
        hex: color.hex,
        available: inStock || (colors.get(color.id)?.available ?? false),
      });
    }

    const price = Number(product.price);
    return {
      productId: String(product.id),
      productName: product.name,
      slug: product.slug,
      price,
      salePrice: Math.round((price * (100 - product.discountPercent)) / 100),
      discountPercent: product.discountPercent,
      isNew: product.isNew,
      isBestSeller: product.isBestSeller,
      images: product.images.map(({ fileId, colorId, sortOrder }) => ({
        fileId: String(fileId),
        colorId: colorId === null ? null : String(colorId),
        sortOrder,
      })),
      colors: [...colors.values()],
      availability,
    };
  }

  async listForUser(userId: number, page = 1, limit = 20) {
    const where = { userId };
    const skip = (page - 1) * limit;

    return this.prisma.$transaction(async (tx) => {
      const total = await tx.wishlistItem.count({ where });
      const entries =
        skip >= total
          ? []
          : await tx.wishlistItem.findMany({
            where,
            skip,
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { productId: 'desc' }],
            select: { product: { select: productSelect } },
          });

      return {
        items: entries.map(({ product }) => this.toItem(product)),
        pagination: { page, limit, total },
      };
    });
  }

  async add(userId: number, productId: number) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE },
      select: productSelect,
    });
    if (!product) {
      throw new NotFoundException(
        apiErrorPayload(
          ErrorCode.NOT_FOUND,
          'Sản phẩm không tồn tại hoặc không được hiển thị.',
        ),
      );
    }

    try {
      await this.prisma.wishlistItem.create({
        data: { userId, productId },
        select: { productId: true },
      });
    } catch (error) {
      // nếu khách gửi PUT /me/wishlist/123 hai lần, lần đầu tạo bản ghi, lần sau gặp P2002.
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }
    }

    return this.toItem(product);
  }

  async remove(userId: number, productId: number): Promise<void> {
    await this.prisma.wishlistItem.deleteMany({ where: { userId, productId } });
  }
}
