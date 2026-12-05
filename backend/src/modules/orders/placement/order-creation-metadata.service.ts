import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  productImagesQuery,
  toProductImage,
} from '../../products/product-image.mapper';

import type {
  PersistedOrder,
} from '../persistence/order-persistence.service';

import type {
  OrderCreationImage,
  OrderCreationResponseMetadata,
} from './order-creation-response.mapper';

function invalidMetadata(field: string): never {
  throw new InternalServerErrorException(
    `Inconsistent order creation metadata: ${field}.`,
  );
}

function isPositiveId(value: number): boolean {
  return (
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647
  );
}

@Injectable()
export class OrderCreationMetadataService {
  /**
   * Resolve trusted response metadata using the
   * original order creation transaction.
   *
   * No writes, external requests or nested transactions.
   * Reuse the existing M02 product image contract.
   */
  async resolve(
    tx: Prisma.TransactionClient,
    order: Readonly<PersistedOrder>,
  ): Promise<OrderCreationResponseMetadata> {
    if (
      !isPositiveId(order.id) ||
      !isPositiveId(order.userId) ||
      order.items.length === 0
    ) {
      return invalidMetadata('order');
    }

    const variantIds = new Set<number>();

    for (const item of order.items) {
      if (
        item.orderId !== order.id ||
        !isPositiveId(item.variantId) ||
        variantIds.has(item.variantId)
      ) {
        return invalidMetadata('items.variantId');
      }

      variantIds.add(item.variantId);
    }

    // Read the authenticated order customer's name.
    const customer = await tx.user.findUnique({
      where: {
        id: order.userId,
      },
      select: {
        id: true,
        fullName: true,
      },
    });

    if (
      !customer ||
      customer.id !== order.userId ||
      typeof customer.fullName !== 'string' ||
      customer.fullName.trim() === ''
    ) {
      return invalidMetadata('customer');
    }

    // Read all variants and their images in one
    // batched Prisma query.
    const variants = await tx.productVariant.findMany({
      where: {
        id: {
          in: Array.from(variantIds),
        },
      },
      select: {
        id: true,
        colorId: true,
        product: {
          select: {
            images: productImagesQuery,
          },
        },
      },
    });

    if (variants.length !== variantIds.size) {
      return invalidMetadata('variants');
    }

    const imagesByVariantId = new Map<
      number,
      OrderCreationImage
    >();

    for (const variant of variants) {
      if (
        !variantIds.has(variant.id) ||
        imagesByVariantId.has(variant.id) ||
        !isPositiveId(variant.colorId)
      ) {
        return invalidMetadata('variant.identity');
      }

      const images = variant.product.images;

      // M02 already sorts by sortOrder and id.
      // Prefer the exact variant color.
      const selected =
        images.find(
          (image) => image.colorId === variant.colorId,
        ) ??
        images.find(
          (image) => image.colorId === null,
        );

      // Never invent a File ID or display
      // another color as the ordered variant.
      if (!selected) {
        return invalidMetadata('variant.image');
      }

      if (
        !isPositiveId(selected.fileId) ||
        !selected.file ||
        typeof selected.file.storageKey !== 'string' ||
        selected.file.storageKey.trim() === ''
      ) {
        return invalidMetadata('variant.image.file');
      }

      const image = toProductImage(selected);

      if (
        image.fileId !== String(selected.fileId) ||
        !image.url.startsWith('/uploads/') ||
        image.url === '/uploads/'
      ) {
        return invalidMetadata('variant.image.url');
      }

      imagesByVariantId.set(
        variant.id,
        {
          fileId: image.fileId,
          url: image.url,
        },
      );
    }

    if (imagesByVariantId.size !== variantIds.size) {
      return invalidMetadata('imagesByVariantId');
    }

    return {
      customerName: customer.fullName,
      imagesByVariantId,
    };
  }
}
