import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../../common/errors/api-error';
import type { PrismaTransactionClient } from '../../../common/database/prisma.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { ProductRequester } from '../catalog/products.service';
import { VariantPatchDto } from './dto/variant-patch.dto';
import {
  assertVariantManager,
  MAX_INT32,
  MAX_VARIANT_LABEL_LENGTH,
  notFoundError,
  parsePositiveInt32,
  toVariantResponse,
  validationError,
  versionConflictError,
} from './variant.utils';

const VERSION_CONFLICT_MESSAGE = 'Version biến thể đã thay đổi.';

@Injectable()
export class VariantPatchService {
  constructor(private readonly prisma: PrismaService) {}

  async update(
    variantIdValue: string,
    dto: VariantPatchDto,
    requester: ProductRequester,
  ) {
    assertVariantManager(requester, 'Bạn không có quyền cập nhật biến thể.');
    this.validatePatch(dto, requester);

    const variantId = parsePositiveInt32(variantIdValue, 'ID biến thể');
    const actorId = parsePositiveInt32(String(requester.id));
    const data = this.buildUpdateData(dto);

    return this.prisma.$transaction((tx) =>
      this.updateInTransaction(tx, variantId, actorId, dto, data),
    );
  }

  private validatePatch(
    dto: VariantPatchDto,
    requester: ProductRequester,
  ): void {
    if (
      !Number.isSafeInteger(dto.version) ||
      dto.version < 1 ||
      dto.version > MAX_INT32
    ) {
      throw validationError('Version không hợp lệ.');
    }

    const fields = [
      dto.status,
      dto.colorDisplayLabel,
      dto.sizeDisplayLabel,
    ];

    if (fields.every((value) => value === undefined)) {
      throw validationError('Phải cung cấp ít nhất một trường cần cập nhật.');
    }

    if (requester.role === UserRole.STAFF && dto.status === 'ACTIVE') {
      throw new ForbiddenException(
        apiErrorPayload(
          ErrorCode.FORBIDDEN,
          'STAFF chỉ được ẩn hoặc ngừng bán biến thể.',
        ),
      );
    }

    if (
      dto.status !== undefined &&
      dto.status !== 'ACTIVE' &&
      dto.status !== 'INACTIVE'
    ) {
      throw validationError('Trạng thái biến thể không hợp lệ.');
    }

    this.validateLabel(dto.colorDisplayLabel);
    this.validateLabel(dto.sizeDisplayLabel);
  }

  private validateLabel(value: string | undefined): void {
    if (
      value !== undefined &&
      (typeof value !== 'string' ||
        value.length < 1 ||
        value.length > MAX_VARIANT_LABEL_LENGTH)
    ) {
      throw validationError('Nhãn hiển thị không hợp lệ.');
    }
  }

  private buildUpdateData(
    dto: VariantPatchDto,
  ): Prisma.ProductVariantUpdateManyMutationInput {
    return {
      version: { increment: 1 },
      ...(dto.status !== undefined
        ? { isActive: dto.status === 'ACTIVE' }
        : {}),
      ...(dto.colorDisplayLabel !== undefined
        ? { colorDisplayLabel: dto.colorDisplayLabel }
        : {}),
      ...(dto.sizeDisplayLabel !== undefined
        ? { sizeDisplayLabel: dto.sizeDisplayLabel }
        : {}),
    };
  }

  private async updateInTransaction(
    tx: PrismaTransactionClient,
    variantId: number,
    actorId: number,
    dto: VariantPatchDto,
    data: Prisma.ProductVariantUpdateManyMutationInput,
  ) {
    const before = await tx.productVariant.findUnique({
      where: { id: variantId },
    });

    if (!before) {
      throw notFoundError('Biến thể không tồn tại.');
    }

    if (before.version !== dto.version) {
      throw versionConflictError(VERSION_CONFLICT_MESSAGE);
    }

    const result = await tx.productVariant.updateMany({
      where: { id: variantId, version: dto.version },
      data,
    });

    if (result.count !== 1) {
      throw versionConflictError(VERSION_CONFLICT_MESSAGE);
    }

    const updated = await tx.productVariant.findUniqueOrThrow({
      where: { id: variantId },
    });
    const response = toVariantResponse(updated);

    await tx.auditLog.create({
      data: {
        actorId,
        action: 'PRODUCT_VARIANT_UPDATE',
        entityType: 'ProductVariant',
        entityId: String(variantId),
        before: {
          status: before.isActive ? 'ACTIVE' : 'INACTIVE',
          colorDisplayLabel: before.colorDisplayLabel,
          sizeDisplayLabel: before.sizeDisplayLabel,
          version: before.version,
        } as Prisma.JsonObject,
        after: {
          ...response,
          colorDisplayLabel: updated.colorDisplayLabel,
          sizeDisplayLabel: updated.sizeDisplayLabel,
        } as Prisma.JsonObject,
      },
    });

    return response;
  }
}
