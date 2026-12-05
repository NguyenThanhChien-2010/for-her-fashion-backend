import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { isEmail } from 'class-validator';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

export const ORDER_SHIPPING_LIMITS = {
  recipientName: 150,
  phone: 20,
  email: 191,
  addressLine: 255,
  province: 100,
  ward: 100,
  district: 100,
  postalCode: 10,
} as const;

export const ORDER_SHIPPING_PHONE_PATTERN =
  /^\+?[0-9]{9,15}$/;

export interface OrderShippingAddress {
  recipientName: string;
  phone: string;
  email: string;
  addressLine: string;
  province: string;
  ward: string | null;
  district: string | null;
  postalCode: string | null;
}

export interface OrderShippingColumns {
  shipName: string;
  shipPhone: string;
  shipEmail: string;
  shipAddress: string;
  shipProvince: string;
  shipWard: string | null;
  shipDistrict: string | null;
  shipPostalCode: string | null;
}

type AddressErrorMode = 'REQUEST' | 'SNAPSHOT';

function invalid(
  mode: AddressErrorMode,
  field: string,
): never {
  const details = [
    {
      field: `address.${field}`,
      message: 'Trường thông tin giao hàng không hợp lệ.',
    },
  ];

  if (mode === 'SNAPSHOT') {
    throw new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        'Dữ liệu địa chỉ báo giá không hợp lệ. Vui lòng tạo báo giá mới.',
        details,
      ),
    );
  }

  throw new BadRequestException(
    apiErrorPayload(
      ErrorCode.VALIDATION_ERROR,
      'Thông tin giao hàng không hợp lệ.',
      details,
    ),
  );
}

function readObject(
  value: unknown,
  mode: AddressErrorMode,
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return invalid(mode, 'object');
  }

  return value as Record<string, unknown>;
}

function requiredText(
  value: unknown,
  field: string,
  maxLength: number,
  mode: AddressErrorMode,
): string {
  if (typeof value !== 'string') {
    return invalid(mode, field);
  }

  const normalized = value.trim();

  if (
    normalized.length === 0 ||
    Array.from(normalized).length > maxLength ||
    Array.from(normalized).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127;
    })
  ) {
    return invalid(mode, field);
  }

  return normalized;
}

function optionalText(
  value: unknown,
  field: string,
  maxLength: number,
  mode: AddressErrorMode,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  return requiredText(
    value,
    field,
    maxLength,
    mode,
  );
}

function normalizeAddress(
  address: Record<string, unknown>,
  email: unknown,
  mode: AddressErrorMode,
): OrderShippingAddress {
  const recipientName = requiredText(
    address.recipientName,
    'recipientName',
    ORDER_SHIPPING_LIMITS.recipientName,
    mode,
  );

  const phone = requiredText(
    address.phone,
    'phone',
    ORDER_SHIPPING_LIMITS.phone,
    mode,
  );

  if (!ORDER_SHIPPING_PHONE_PATTERN.test(phone)) {
    return invalid(mode, 'phone');
  }

  const normalizedEmail = requiredText(
    email,
    'email',
    ORDER_SHIPPING_LIMITS.email,
    mode,
  );

  if (!isEmail(normalizedEmail)) {
    return invalid(mode, 'email');
  }

  return {
    recipientName,
    phone,
    email: normalizedEmail,

    addressLine: requiredText(
      address.addressLine,
      'addressLine',
      ORDER_SHIPPING_LIMITS.addressLine,
      mode,
    ),

    province: requiredText(
      address.province,
      'province',
      ORDER_SHIPPING_LIMITS.province,
      mode,
    ),

    ward: optionalText(
      address.ward,
      'ward',
      ORDER_SHIPPING_LIMITS.ward,
      mode,
    ),

    district: optionalText(
      address.district,
      'district',
      ORDER_SHIPPING_LIMITS.district,
      mode,
    ),

    postalCode: optionalText(
      address.postalCode,
      'postalCode',
      ORDER_SHIPPING_LIMITS.postalCode,
      mode,
    ),
  };
}

/**
 * Build a shipping snapshot using server-owned email.
 * Never trust an email supplied in the checkout address.
 */
export function buildOrderShippingAddress(
  input: unknown,
  accountEmail: unknown,
): OrderShippingAddress {
  const address = readObject(input, 'REQUEST');

  if (
    Object.prototype.hasOwnProperty.call(
      address,
      'email',
    )
  ) {
    return invalid('REQUEST', 'email');
  }

  return normalizeAddress(
    address,
    accountEmail,
    'REQUEST',
  );
}

/**
 * Read a previously persisted shipping snapshot.
 * Legacy incomplete snapshots require a new quote.
 */
export function readOrderShippingAddress(
  input: unknown,
): OrderShippingAddress {
  const address = readObject(
    input,
    'SNAPSHOT',
  );

  return normalizeAddress(
    address,
    address.email,
    'SNAPSHOT',
  );
}

/**
 * Map a validated address into Prisma Order columns.
 * This function performs no database writes.
 */
export function toOrderShippingColumns(
  input: OrderShippingAddress,
): OrderShippingColumns {
  return {
    shipName: input.recipientName,
    shipPhone: input.phone,
    shipEmail: input.email,
    shipAddress: input.addressLine,
    shipProvince: input.province,
    shipWard: input.ward,
    shipDistrict: input.district,
    shipPostalCode: input.postalCode,
  };
}
