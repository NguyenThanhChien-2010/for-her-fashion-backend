import { InternalServerErrorException } from '@nestjs/common';

import {
  DeliveryStatus,
  PaymentMethod,
  PaymentStatus,
  SyncState,
} from '@prisma/client';

import type { Prisma } from '@prisma/client';

import type { OrderCreationImage, OrderCreationResponseMetadata } from '../../placement/order-creation-response.mapper';

export type OrderReadRecord = Pick<Prisma.OrderGetPayload<{ include: { items: true } }>,
  'id' | 'userId' | 'code' | 'createdAt' | 'status' | 'deliveryStatus' |
  'paymentStatus' | 'paymentMethod' | 'items' | 'shipName' | 'shipPhone' |
  'shipAddress' | 'shipWard' | 'shipDistrict' | 'shipProvince' | 'subtotal' |
  'discountAmount' | 'shippingFee' | 'total' | 'paymentExpiresAt' | 'version' | 'note'>;

export interface OrderReadMetadata extends OrderCreationResponseMetadata {
  readonly kiotOrderCode: string | null;
  readonly syncStatus: SyncState;
}

function invalidResponse(field: string): never {
  throw new InternalServerErrorException(
    `Inconsistent order read response: ${field}.`,
  );
}

function positiveId(
  value: number,
  field: string,
): string {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > 2_147_483_647
  ) {
    return invalidResponse(field);
  }

  return String(value);
}

function nonEmptyText(
  value: string,
  field: string,
): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0
  ) {
    return invalidResponse(field);
  }

  return value;
}

function toMoney(
  value: Prisma.Decimal,
  field: string,
): number {
  if (
    !value.isFinite() ||
    !value.isInteger() ||
    value.isNegative() ||
    value.gt(999_999_999_999)
  ) {
    return invalidResponse(field);
  }

  const amount = value.toNumber();

  if (!Number.isSafeInteger(amount)) {
    return invalidResponse(field);
  }

  return amount;
}

function toIsoDate(
  value: Date,
  field: string,
): string {
  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime())
  ) {
    return invalidResponse(field);
  }

  return value.toISOString();
}

const orderStatuses = new Set([
  'AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PREPARING',
  'SHIPPING', 'DELIVERED', 'CANCELLED', 'DELIVERY_UNSUCCESSFUL',
]);

function validateReadState(order: Readonly<OrderReadRecord>, metadata: Readonly<OrderReadMetadata>): void {
  positiveId(order.version, 'version');
  if (!orderStatuses.has(order.status) ||
      !Object.values(PaymentStatus).includes(order.paymentStatus) ||
      !Object.values(PaymentMethod).includes(order.paymentMethod) ||
      !Object.values(DeliveryStatus).includes(order.deliveryStatus) ||
      !Object.values(SyncState).includes(metadata.syncStatus)) {
    invalidResponse('state');
  }
  if (metadata.kiotOrderCode !== null) {
    nonEmptyText(metadata.kiotOrderCode, 'kiotOrderCode');
  }
}

function mapImage(
  image: OrderCreationImage | undefined,
): { fileId: string; url: string } {
  if (
    !image ||
    !/^[1-9][0-9]*$/.test(image.fileId)
  ) {
    return invalidResponse('items.image.fileId');
  }

  const url = nonEmptyText(
    image.url,
    'items.image.url',
  );

  return {
    fileId: image.fileId,
    url,
  };
}

/**
 * Map a persisted order into the M06 OpenAPI Order schema.
 *
 * Metadata must come from trusted backend queries.
 * This mapper performs no writes, network calls or transactions.
 * Supports historical order tracking; no status transitions.
 */
export function mapOrderReadResponse(
  order: Readonly<OrderReadRecord>,
  metadata: Readonly<OrderReadMetadata>,
) {
  validateReadState(order, metadata);

  const id = positiveId(order.id, 'id');

  const customerId = positiveId(
    order.userId,
    'customerId',
  );

  const customerName = nonEmptyText(
    metadata.customerName,
    'customerName',
  );

  const subtotal = toMoney(
    order.subtotal,
    'subtotal',
  );

  const discountAmount = toMoney(
    order.discountAmount,
    'discountAmount',
  );

  const shippingFee = toMoney(
    order.shippingFee,
    'shippingFee',
  );

  const totalAmount = toMoney(
    order.total,
    'totalAmount',
  );

  if (
    discountAmount > subtotal ||
    subtotal - discountAmount + shippingFee !== totalAmount
  ) {
    return invalidResponse('financialTotals');
  }

  if (order.items.length === 0) {
    return invalidResponse('items');
  }

  const seenIds = new Set<number>();

  let grossSum = 0;
  let discountSum = 0;
  let netSum = 0;

  const items = order.items.map((item) => {
    if (
      item.orderId !== order.id ||
      seenIds.has(item.id) ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > 2_147_483_647
    ) {
      return invalidResponse('items.identity');
    }

    seenIds.add(item.id);

    const unitPrice = toMoney(
      item.unitPrice,
      'items.unitPrice',
    );

    const lineTotal = toMoney(
      item.lineTotal,
      'items.lineTotal',
    );

    const itemDiscount = toMoney(
      item.discountAmount,
      'items.discountAmount',
    );

    const netAmount = toMoney(
      item.netAmount,
      'items.netAmount',
    );

    if (
      !Number.isSafeInteger(unitPrice * item.quantity) ||
      lineTotal !== unitPrice * item.quantity ||
      itemDiscount > lineTotal ||
      lineTotal - itemDiscount !== netAmount
    ) {
      return invalidResponse('items.financialTotals');
    }

    grossSum += lineTotal;
    discountSum += itemDiscount;
    netSum += netAmount;

    return {
      id: positiveId(item.id, 'items.id'),

      variantId: positiveId(
        item.variantId,
        'items.variantId',
      ),

      sku: nonEmptyText(item.sku, 'items.sku'),

      productName: nonEmptyText(
        item.productName,
        'items.productName',
      ),

      colorName: nonEmptyText(
        item.colorName,
        'items.colorName',
      ),

      sizeCode: nonEmptyText(
        item.sizeCode,
        'items.sizeCode',
      ),

      image: mapImage(
        metadata.imagesByVariantId.get(item.variantId),
      ),

      quantity: item.quantity,
      unitPrice,
      discountAmount: itemDiscount,
      netAmount,
    };
  });

  if (
    grossSum !== subtotal ||
    discountSum !== discountAmount ||
    netSum !== subtotal - discountAmount
  ) {
    return invalidResponse('items.aggregateTotals');
  }

  const phone = order.shipPhone;

  if (!/^\+?[0-9]{9,15}$/.test(phone)) {
    return invalidResponse('address.phone');
  }

  const addressLine = [
    nonEmptyText(order.shipAddress, 'address.addressLine'),
    order.shipWard,
    order.shipDistrict,
    nonEmptyText(order.shipProvince, 'address.province'),
  ]
    .filter((part) => part !== null && part !== '')
    .join(', ');

  return {
    id,

    code: nonEmptyText(order.code, 'code'),

    customerId,
    customerName,

    createdAt: toIsoDate(
      order.createdAt,
      'createdAt',
    ),

    status: order.status,

    deliveryStatus: order.deliveryStatus,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,

    items,

    address: {
      recipientName: nonEmptyText(
        order.shipName,
        'address.recipientName',
      ),
      phone,
      addressLine,
    },

    shipping: {
      carrierName: null,
      trackingCode: null,
      status: order.deliveryStatus,
      estimatedDeliveryFrom: null,
      estimatedDeliveryTo: null,
    },

    subtotal,
    discountAmount,
    shippingFee,
    totalAmount,

    paymentExpiresAt:
      order.paymentExpiresAt === null
        ? null
        : toIsoDate(
            order.paymentExpiresAt,
            'paymentExpiresAt',
          ),

    kiotOrderCode: metadata.kiotOrderCode,
    syncStatus: metadata.syncStatus,

    version: order.version,
    note: order.note,
  } satisfies Prisma.JsonObject;
}

export type OrderReadResponse = ReturnType<
  typeof mapOrderReadResponse
>;
