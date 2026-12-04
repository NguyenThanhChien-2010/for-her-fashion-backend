import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';
import type { ProductRequester } from '../catalog/products.service';
import type { VariantResponse } from './variant.types';

export const MAX_INT32 = 2_147_483_647;
export const MAX_SIZE_CODE_LENGTH = 10;
export const MAX_VARIANT_LABEL_LENGTH = 100;
export const MAX_SKU_LENGTH = 80;

interface VariantRecord {
  id: number;
  productId: number;
  colorId: number;
  sizeCode: string;
  sku: string;
  isActive: boolean;
  version: number;
}

export function validationError(message: string): BadRequestException {
  return new BadRequestException(
    apiErrorPayload(ErrorCode.VALIDATION_ERROR, message),
  );
}

export function notFoundError(message: string): NotFoundException {
  return new NotFoundException(
    apiErrorPayload(ErrorCode.NOT_FOUND, message),
  );
}

export function conflictError(message: string): ConflictException {
  return new ConflictException(
    apiErrorPayload(ErrorCode.CONFLICT, message),
  );
}

export function versionConflictError(message: string): ConflictException {
  return new ConflictException(
    apiErrorPayload(ErrorCode.VERSION_CONFLICT, message),
  );
}

export function parsePositiveInt32(
  value: string,
  fieldName = 'ID',
): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw validationError(`${fieldName} không hợp lệ.`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed > MAX_INT32) {
    throw validationError(`${fieldName} vượt phạm vi hỗ trợ.`);
  }

  return parsed;
}

export function assertVariantManager(
  requester: ProductRequester,
  message: string,
): void {
  if (
    requester.role !== UserRole.ADMIN &&
    requester.role !== UserRole.STAFF
  ) {
    throw new ForbiddenException(
      apiErrorPayload(ErrorCode.FORBIDDEN, message),
    );
  }
}

export function toVariantResponse(
  variant: VariantRecord,
): VariantResponse {
  return {
    id: String(variant.id),
    productId: String(variant.productId),
    colorId: String(variant.colorId),
    sizeCode: variant.sizeCode,
    sku: variant.sku,
    status: variant.isActive ? 'ACTIVE' : 'INACTIVE',
    version: variant.version,
  };
}
