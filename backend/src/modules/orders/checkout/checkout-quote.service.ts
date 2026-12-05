import { OrderShippingAddressService } from '../shipping/order-shipping-address.service';

import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import type {
  CheckoutQuoteDto,
} from './checkout-quote.dto';

import {
  CheckoutPromotionService,
} from './checkout-promotion.service';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../common/validators/positive-int32-id';

import {
  cartVariantSelect,
  toCartItem,
} from '../../cart/cart-item.mapper';

import {
  MAX_VND_AMOUNT,
} from '../../vouchers/voucher.rules';

export const CHECKOUT_SHIPPING_FEE = 30_000;

export interface QuotePriceItem {
  originalUnitPrice: number;
  unitPrice: number;
  quantity: number;
}

function invalid(message: string): never {
  throw new UnprocessableEntityException(
    apiErrorPayload(
      ErrorCode.BUSINESS_RULE_VIOLATION,
      message,
    ),
  );
}

function conflict(message: string): never {
  throw new ConflictException(
    apiErrorPayload(
      ErrorCode.CONFLICT,
      message,
    ),
  );
}

export function calculateQuoteTotals(
  items: ReadonlyArray<QuotePriceItem>,
  promotionDiscount = 0,
) {
  if (items.length === 0) {
    return invalid(
      'Cần ít nhất một sản phẩm.',
    );
  }

  let subtotal = 0;
  let merchandiseSubtotal = 0;

  for (const item of items) {
    const {
      originalUnitPrice,
      unitPrice,
      quantity,
    } = item;

    if (
      !Number.isSafeInteger(originalUnitPrice) ||
      !Number.isSafeInteger(unitPrice) ||
      !Number.isSafeInteger(quantity) ||
      originalUnitPrice <= 0 ||
      unitPrice < 0 ||
      unitPrice > originalUnitPrice ||
      quantity <= 0
    ) {
      return invalid(
        'Giá hoặc số lượng không hợp lệ.',
      );
    }

    subtotal += originalUnitPrice * quantity;

    merchandiseSubtotal +=
      unitPrice * quantity;

    if (
      !Number.isSafeInteger(subtotal) ||
      subtotal > MAX_VND_AMOUNT
    ) {
      return invalid(
        'Tiền hàng vượt giới hạn hỗ trợ.',
      );
    }
  }

  if (
    !Number.isSafeInteger(promotionDiscount) ||
    promotionDiscount < 0 ||
    promotionDiscount > merchandiseSubtotal
  ) {
    return invalid(
      'Số tiền ưu đãi không hợp lệ.',
    );
  }

  const discountAmount =
    subtotal -
    merchandiseSubtotal +
    promotionDiscount;

  const totalAmount =
    merchandiseSubtotal -
    promotionDiscount +
    CHECKOUT_SHIPPING_FEE;

  if (totalAmount > MAX_VND_AMOUNT) {
    return invalid(
      'Tổng tiền vượt giới hạn hỗ trợ.',
    );
  }

  return {
    subtotal,
    merchandiseSubtotal,
    discountAmount,
    shippingFee: CHECKOUT_SHIPPING_FEE,
    totalAmount,
  };
}

function readContextItems(
  value: Prisma.JsonValue,
) {
  if (
    !Array.isArray(value) ||
    value.length === 0
  ) {
    return conflict(
      'Phiên thanh toán không có sản phẩm.',
    );
  }

  const seen = new Set<string>();

  return value.map((row) => {
    if (
      row === null ||
      typeof row !== 'object' ||
      Array.isArray(row)
    ) {
      return conflict(
        'Dữ liệu phiên thanh toán không hợp lệ.',
      );
    }

    const {
      id,
      variantId,
      quantity,
    } = row;

    if (
      typeof id !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(id) ||
      typeof variantId !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(variantId) ||
      typeof quantity !== 'number' ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      quantity > 2_147_483_647 ||
      seen.has(variantId)
    ) {
      return conflict(
        'Dữ liệu SKU không hợp lệ.',
      );
    }

    seen.add(variantId);

    return {
      id: Number(id),
      variantId: Number(variantId),
      quantity,
    };
  });
}

@Injectable()
export class CheckoutQuoteService {
  constructor(
    private readonly promotions: CheckoutPromotionService,
    private readonly shipping: OrderShippingAddressService,
  ) {}

  async create(
    tx: Prisma.TransactionClient,
    userId: number,
    input: CheckoutQuoteDto,
  ) {
    // Validate promotion selection.
    this.promotions.validateSelection(input);

    // Read checkout context and current prices.
    const prepared = await this.prepare(
      tx,
      userId,
      input.checkoutContextId,
    );

    // Resolve shipping using the authenticated account.
    const shippingAddress = await this.shipping.resolve(
      tx,
      userId,
      input.address,
    );

    // Evaluate promotion with server-side data
    // and authenticated customer identity.
    const promotion = await this.promotions.evaluate(
      input,
      prepared.merchandiseSubtotal,
      tx,
      {
        userId,
        lines: prepared.items,
      },
    );

    const {
      contextId,
      source,
      expiresAt,
      items,
    } = prepared;

    // Calculate final quote totals.
    const {
      subtotal,
      merchandiseSubtotal,
      discountAmount,
      shippingFee,
      totalAmount,
    } = calculateQuoteTotals(
      items,
      promotion.discountAmount,
    );

    // Preserve promotion information at quote time.
    const promotionSnapshot = {
      snapshotVersion: 1,

      source,

      promotionType:
        promotion.promotionType,

      promotionPercent:
        promotion.promotionPercent,

      promotionDiscount:
        promotion.discountAmount,

      productDiscountAmount:
        subtotal - merchandiseSubtotal,

      merchandiseSubtotal,

      requiresVerification:
        promotion.requiresVerification,

      voucherCode:
        promotion.voucherCode,

      // M05 voucher snapshot.
      ...(promotion.voucherId !== undefined
        ? {
            voucherId:
              promotion.voucherId,
          }
        : {}),

      ...(promotion.voucherVersion !== undefined
        ? {
            voucherVersion:
              promotion.voucherVersion,
          }
        : {}),

      // M09 membership snapshot.
      ...(promotion.membershipTier !== undefined &&
      promotion.membershipPolicyVersion !== undefined
        ? {
            membershipTier:
              promotion.membershipTier,

            membershipPolicyVersion:
              promotion.membershipPolicyVersion,

            memberProfileId:
              promotion.memberProfileId ?? null,
          }
        : {}),

      // M09 birthday snapshot.
      ...(promotion.birthdayYear != null
        ? {
            birthdayYear:
              promotion.birthdayYear,
          }
        : {}),


      paymentMethod:
        input.paymentMethod,

      address: {
        ...shippingAddress,
      },
    } satisfies Prisma.InputJsonObject;

    // Recheck expiry before persistence.
    if (
      expiresAt.getTime() <= Date.now()
    ) {
      return conflict(
        'Phiên thanh toán đã hết hạn.',
      );
    }

    // Checkout quote does not create orders,
    // deduct inventory or reserve promotions.
    const quote = await tx.checkoutQuote.create({
      data: {
        contextId,

        subtotal,

        discountAmount,

        shippingFee,

        totalAmount,

        promotionSnapshot,

        itemsSnapshot: items,

        expiresAt,
      },

      select: {
        id: true,
      },
    });

    return {
      id: String(quote.id),

      checkoutContextId:
        String(contextId),

      items,

      subtotal,

      discountAmount,

      shippingFee,

      totalAmount,

      currency: 'VND' as const,

      ...(promotion.membershipTier !== undefined
        ? {
            membershipTier:
              promotion.membershipTier,
          }
        : {}),

      promotionType:
        promotion.promotionType,

      promotionPercent:
        promotion.promotionPercent,

      requiresVerification:
        promotion.requiresVerification,
    };
  }

  async prepare(
    tx: Prisma.TransactionClient,
    userId: number,
    checkoutContextId: string,
  ) {
    if (
      !POSITIVE_INT32_ID_PATTERN.test(
        checkoutContextId,
      )
    ) {
      return invalid(
        'Mã phiên thanh toán không hợp lệ.',
      );
    }

    const context =
      await tx.checkoutContext.findFirst({
        where: {
          id: Number(checkoutContextId),
          userId,
        },
      });

    if (!context) {
      throw new NotFoundException(
        apiErrorPayload(
          ErrorCode.NOT_FOUND,
          'Không tìm thấy phiên thanh toán.',
        ),
      );
    }

    if (
      context.expiresAt.getTime() <= Date.now()
    ) {
      return conflict(
        'Phiên thanh toán đã hết hạn.',
      );
    }

    if (
      context.source !== 'CART' &&
      context.source !== 'BUY_NOW'
    ) {
      return conflict(
        'Nguồn phiên thanh toán không hợp lệ.',
      );
    }

    const requested = readContextItems(
      context.items,
    );

    const variants =
      await tx.productVariant.findMany({
        where: {
          id: {
            in: requested.map(
              (item) => item.variantId,
            ),
          },
        },

        select: cartVariantSelect,
      });

    const variantMap = new Map(
      variants.map(
        (variant) => [
          variant.id,
          variant,
        ],
      ),
    );

    const items = requested.map((row) => {
      const variant = variantMap.get(
        row.variantId,
      );

      if (!variant) {
        return conflict(
          'Có SKU không còn tồn tại.',
        );
      }

      const item = toCartItem({
        id: row.id,

        quantity: row.quantity,

        selected: true,

        variant,
      });

      if (!item.eligible) {
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',

          message:
            'Có SKU không đủ điều kiện thanh toán.',

          details: [
            {
              field: 'items.quantity',

              message:
                `${item.sku}: ${item.ineligibleReason}`,
            },
          ],
        });
      }

      return item;
    });

    if (
      context.expiresAt.getTime() <= Date.now()
    ) {
      return conflict(
        'Phiên thanh toán đã hết hạn.',
      );
    }

    const totals = calculateQuoteTotals(
      items,
    );

    return {
      contextId: context.id,

      source: context.source,

      expiresAt: context.expiresAt,

      items,

      ...totals,
    };
  }
}