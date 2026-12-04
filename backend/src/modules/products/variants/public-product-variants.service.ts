import { Injectable } from '@nestjs/common';
import { ProductStatus, SyncState } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import type { PublicVariantOption } from './variant.types';
import {
  MAX_INT32,
  MAX_SIZE_CODE_LENGTH,
  notFoundError,
  validationError,
} from './variant.utils';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 100;

export interface PublicProductVariantsQuery {
  colorId?: string;
  sizeCode?: string;
  page?: string;
  limit?: string;
}

interface ParsedVariantsQuery {
  colorId?: number;
  sizeCode?: string;
  page: number;
  limit: number;
  offset: number;
}

interface VariantWithInventory {
  id: number;
  colorId: number;
  sizeCode: string;
  sku: string;
  inventory: {
    quantity: number;
    syncStatus: SyncState;
  } | null;
}

@Injectable()
export class PublicProductVariantsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    productIdValue: string,
    query: PublicProductVariantsQuery,
  ) {
    const productId = this.parsePositiveInteger(
      productIdValue,
      'productId',
      MAX_INT32,
    );
    const parsedQuery = this.parseQuery(query);

    await this.assertProductVisible(productId);

    const where = {
      productId,
      isActive: true,
      ...(parsedQuery.colorId !== undefined
        ? { colorId: parsedQuery.colorId }
        : {}),
      ...(parsedQuery.sizeCode !== undefined
        ? { sizeCode: parsedQuery.sizeCode }
        : {}),
    };

    const [total, variants] = await Promise.all([
      this.prisma.productVariant.count({ where }),
      this.prisma.productVariant.findMany({
        where,
        skip: parsedQuery.offset,
        take: parsedQuery.limit,
        orderBy: [{ size: { sortOrder: 'asc' } }, { id: 'asc' }],
        select: {
          id: true,
          colorId: true,
          sizeCode: true,
          sku: true,
          inventory: {
            select: { quantity: true, syncStatus: true },
          },
        },
      }),
    ]);

    return {
      items: variants.map((variant) => this.toPublicOption(variant)),
      pagination: {
        page: parsedQuery.page,
        limit: parsedQuery.limit,
        total,
      },
    };
  }

  private parseQuery(
    query: PublicProductVariantsQuery,
  ): ParsedVariantsQuery {
    const page = this.parseOptionalInteger(query.page, 'page', DEFAULT_PAGE);
    const limit = this.parseOptionalInteger(
      query.limit,
      'limit',
      DEFAULT_LIMIT,
    );

    if (limit > MAX_LIMIT) {
      throw validationError(`limit không được vượt quá ${MAX_LIMIT}.`);
    }

    const colorId =
      query.colorId === undefined
        ? undefined
        : this.parsePositiveInteger(query.colorId, 'colorId', MAX_INT32);

    this.validateSizeCode(query.sizeCode);

    const offset = (page - 1) * limit;

    if (!Number.isSafeInteger(offset)) {
      throw validationError('Phân trang vượt phạm vi hỗ trợ.');
    }

    return {
      page,
      limit,
      colorId,
      sizeCode: query.sizeCode,
      offset,
    };
  }

  private parseOptionalInteger(
    value: string | undefined,
    field: string,
    fallback: number,
  ): number {
    return value === undefined
      ? fallback
      : this.parsePositiveInteger(value, field);
  }

  private parsePositiveInteger(
    value: string,
    field: string,
    maximum?: number,
  ): number {
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
      throw validationError(`${field} phải là số nguyên dương.`);
    }

    const parsed = Number(value);

    if (
      !Number.isSafeInteger(parsed) ||
      (maximum !== undefined && parsed > maximum)
    ) {
      throw validationError(`${field} vượt phạm vi hỗ trợ.`);
    }

    return parsed;
  }

  private validateSizeCode(sizeCode: string | undefined): void {
    if (
      sizeCode !== undefined &&
      (typeof sizeCode !== 'string' ||
        sizeCode.length === 0 ||
        sizeCode.length > MAX_SIZE_CODE_LENGTH)
    ) {
      throw validationError('sizeCode không hợp lệ.');
    }
  }

  private async assertProductVisible(productId: number): Promise<void> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: ProductStatus.ACTIVE },
      select: { id: true },
    });

    if (!product) {
      throw notFoundError(
        'Sản phẩm không tồn tại hoặc không được hiển thị.',
      );
    }
  }

  private toPublicOption(variant: VariantWithInventory): PublicVariantOption {
    const availableQuantity = Math.max(
      0,
      variant.inventory?.quantity ?? 0,
    );
    const syncStatus = variant.inventory?.syncStatus ?? SyncState.PENDING;
    const availability = this.getAvailability(
      syncStatus,
      availableQuantity,
    );

    return {
      variantId: String(variant.id),
      colorId: String(variant.colorId),
      sizeCode: variant.sizeCode,
      sku: variant.sku,
      availableQuantity,
      availability,
      syncStatus,
    };
  }

  private getAvailability(
    syncStatus: SyncState,
    availableQuantity: number,
  ): PublicVariantOption['availability'] {
    if (syncStatus !== SyncState.CONFIRMED) {
      return 'UNAVAILABLE';
    }

    return availableQuantity > 0 ? 'AVAILABLE' : 'OUT_OF_STOCK';
  }
}
