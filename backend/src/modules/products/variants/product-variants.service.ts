import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { PrismaTransactionClient } from '../../../common/database/prisma.service';
import {
  hashIdempotencyRequest,
  IdempotencyService,
} from '../../../common/services/idempotency.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { ProductRequester } from '../catalog/products.service';
import { VariantCreateDto } from './dto/variant-create.dto';
import {
  assertVariantManager,
  conflictError,
  MAX_SIZE_CODE_LENGTH,
  MAX_SKU_LENGTH,
  notFoundError,
  parsePositiveInt32,
  toVariantResponse,
  validationError,
} from './variant.utils';

const CREATE_VARIANT_SCOPE = 'admin.products.variants.create';
const DUPLICATE_VARIANT_MESSAGE =
  'SKU hoặc tổ hợp sản phẩm/màu/size đã tồn tại.';

interface CreateVariantCommand {
  productId: number;
  colorId: number;
  sizeCode: string;
}

interface VariantOptions {
  baseCode: string;
  colorSkuSuffix: string;
  sizeSkuSuffix: string;
}

@Injectable()
export class ProductVariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async create(
    productIdValue: string,
    dto: VariantCreateDto,
    idempotencyKey: string,
    requester: ProductRequester,
  ) {
    assertVariantManager(requester, 'Bạn không có quyền tạo biến thể.');

    const command = this.toCreateCommand(productIdValue, dto);
    const requestHash = hashIdempotencyRequest({ ...command });

    try {
      return await this.idempotency.execute(
        String(requester.id),
        idempotencyKey,
        CREATE_VARIANT_SCOPE,
        (tx) => this.createInTransaction(tx, command, requester),
        requestHash,
      );
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw conflictError(DUPLICATE_VARIANT_MESSAGE);
      }

      throw error;
    }
  }

  private toCreateCommand(
    productIdValue: string,
    dto: VariantCreateDto,
  ): CreateVariantCommand {
    this.validateSizeCode(dto.sizeCode);

    return {
      productId: parsePositiveInt32(productIdValue),
      colorId: parsePositiveInt32(dto.colorId),
      sizeCode: dto.sizeCode,
    };
  }

  private validateSizeCode(sizeCode: string): void {
    if (
      typeof sizeCode !== 'string' ||
      sizeCode.length === 0 ||
      sizeCode.length > MAX_SIZE_CODE_LENGTH ||
      !/^\S+$/.test(sizeCode)
    ) {
      throw validationError('Mã size không hợp lệ.');
    }
  }

  private async createInTransaction(
    tx: PrismaTransactionClient,
    command: CreateVariantCommand,
    requester: ProductRequester,
  ) {
    const options = await this.loadVariantOptions(tx, command);
    const sku = this.createSku(options);

    await this.assertCombinationAvailable(tx, command, sku);

    const created = await tx.productVariant.create({
      data: { ...command, sku, isActive: true },
    });

    await tx.inventory.create({ data: { variantId: created.id } });

    const response = toVariantResponse(created);

    await tx.auditLog.create({
      data: {
        actorId: parsePositiveInt32(String(requester.id)),
        action: 'PRODUCT_VARIANT_CREATE',
        entityType: 'ProductVariant',
        entityId: String(created.id),
        after: response as Prisma.JsonObject,
      },
    });

    return {
      statusCode: 201,
      data: response as Prisma.JsonObject,
    };
  }

  private async loadVariantOptions(
    tx: PrismaTransactionClient,
    command: CreateVariantCommand,
  ): Promise<VariantOptions> {
    const [productRows, product, color, size] = await Promise.all([
      tx.$queryRaw<{ baseCode: string }[]>`
        SELECT baseCode
        FROM products
        WHERE id = ${command.productId}
        FOR UPDATE
      `,
      tx.product.findUnique({
        where: { id: command.productId },
        select: { id: true },
      }),
      tx.color.findUnique({
        where: { id: command.colorId },
        select: { skuSuffix: true },
      }),
      tx.size.findUnique({
        where: { code: command.sizeCode },
        select: { skuSuffix: true, isActive: true },
      }),
    ]);

    const lockedProduct = productRows[0];

    if (!lockedProduct || !product) {
      throw notFoundError('Sản phẩm không tồn tại.');
    }

    if (!color || !size) {
      throw notFoundError('Màu hoặc size không tồn tại.');
    }

    if (!size.isActive) {
      throw validationError(
        'Không thể tạo biến thể với size đã ngừng sử dụng.',
      );
    }

    return {
      baseCode: lockedProduct.baseCode,
      colorSkuSuffix: color.skuSuffix,
      sizeSkuSuffix: size.skuSuffix,
    };
  }

  private createSku(options: VariantOptions): string {
    const sku =
      options.baseCode + options.colorSkuSuffix + options.sizeSkuSuffix;

    if (sku.length > MAX_SKU_LENGTH) {
      throw validationError(
        `SKU vượt quá độ dài tối đa ${MAX_SKU_LENGTH} ký tự.`,
      );
    }

    return sku;
  }

  private async assertCombinationAvailable(
    tx: PrismaTransactionClient,
    command: CreateVariantCommand,
    sku: string,
  ): Promise<void> {
    const existing = await tx.productVariant.findFirst({
      where: {
        OR: [
          { sku },
          {
            productId: command.productId,
            colorId: command.colorId,
            sizeCode: command.sizeCode,
          },
        ],
      },
      select: { id: true },
    });

    if (existing) {
      throw conflictError(DUPLICATE_VARIANT_MESSAGE);
    }
  }

  private isUniqueConstraintError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
