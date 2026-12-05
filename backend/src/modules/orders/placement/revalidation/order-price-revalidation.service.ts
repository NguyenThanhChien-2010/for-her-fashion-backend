import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../../common/errors/api-error';

import {
  CheckoutQuoteService,
} from '../../checkout/checkout-quote.service';

import {
  readOrderSnapshotItems,
} from '../snapshot/order-snapshot.validator';

import type {
  OrderSnapshotItem,
  ValidatedOrderSnapshot,
} from '../snapshot/order-snapshot.types';

export type PreparedOrderCheckout = Awaited<
  ReturnType<CheckoutQuoteService['prepare']>
>;

@Injectable()
export class OrderPriceRevalidationService {
  constructor(
    private readonly checkoutQuote: CheckoutQuoteService,
  ) {}

  async revalidate(
    tx: Prisma.TransactionClient,
    userId: number,
    contextId: number,
    snapshot: ValidatedOrderSnapshot,
  ): Promise<PreparedOrderCheckout> {
    if (
      !Number.isInteger(contextId) ||
      contextId <= 0 ||
      contextId > 2_147_483_647
    ) {
      return this.conflict('contextId');
    }

    // Reuse the existing checkout preparation.
    // This operation reads current product prices
    // and stock without creating a new quote.
    let prepared: PreparedOrderCheckout;

    try {
      prepared = await this.checkoutQuote.prepare(
        tx,
        userId,
        String(contextId),
      );
    } catch (error) {
      // Invalid current pricing must require
      // a new quote rather than an order.
      if (
        error instanceof UnprocessableEntityException
      ) {
        return this.conflict('currentPricing');
      }

      // Preserve stock conflicts, not-found errors
      // and unexpected infrastructure failures.
      throw error;
    }

    if (prepared.contextId !== contextId) {
      return this.conflict('contextId');
    }

    if (
      prepared.source !==
      snapshot.promotion.source
    ) {
      return this.conflict('source');
    }

    if (
      prepared.expiresAt.getTime() <= Date.now()
    ) {
      return this.conflict('expiresAt');
    }

    // Normalize current items using the same
    // validator that reads persisted snapshots.
    const currentItems = readOrderSnapshotItems(
      prepared.items,
    );

    this.assertItemsMatch(
      snapshot.items,
      currentItems,
    );

    if (
      prepared.subtotal !== snapshot.subtotal
    ) {
      return this.conflict('subtotal');
    }

    if (
      prepared.merchandiseSubtotal !==
      snapshot.merchandiseSubtotal
    ) {
      return this.conflict(
        'merchandiseSubtotal',
      );
    }

    if (
      prepared.shippingFee !==
      snapshot.shippingFee
    ) {
      return this.conflict('shippingFee');
    }

    // The current preparation has no checkout
    // promotion applied yet.
    const expectedProductDiscount =
      snapshot.subtotal -
      snapshot.merchandiseSubtotal;

    if (
      prepared.discountAmount !==
      expectedProductDiscount
    ) {
      return this.conflict(
        'productDiscountAmount',
      );
    }

    if (
      prepared.totalAmount !==
      snapshot.merchandiseSubtotal +
        snapshot.shippingFee
    ) {
      return this.conflict(
        'currentTotalAmount',
      );
    }

    // Promotion evaluation and final payable
    // amount comparison belong to step C.3.
    return prepared;
  }

  private assertItemsMatch(
    expected: ReadonlyArray<OrderSnapshotItem>,
    current: ReadonlyArray<OrderSnapshotItem>,
  ): void {
    if (
      expected.length === 0 ||
      expected.length !== current.length
    ) {
      return this.conflict('items');
    }

    const currentMap = new Map(
      current.map((item) => [
        item.variantId,
        item,
      ]),
    );

    const expectedVariants = new Set(
      expected.map((item) => item.variantId),
    );

    if (
      currentMap.size !== current.length ||
      expectedVariants.size !== expected.length
    ) {
      return this.conflict(
        'items.variantId',
      );
    }

    const fields = [
      'id',
      'variantId',
      'productId',
      'productName',
      'sku',
      'colorName',
      'sizeCode',
      'quantity',
      'originalUnitPrice',
      'discountPercent',
      'unitPrice',
      'lineTotal',
    ] as const;

    for (const item of expected) {
      const actual = currentMap.get(
        item.variantId,
      );

      if (!actual) {
        return this.conflict(
          'items.variantId',
        );
      }

      for (const field of fields) {
        if (item[field] !== actual[field]) {
          return this.conflict(
            `items.${item.variantId}.${field}`,
          );
        }
      }
    }
  }

  private conflict(field: string): never {
    throw new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        'Thông tin báo giá đã thay đổi. Vui lòng tạo báo giá mới.',
        [
          {
            field,
            message: 'Thông tin báo giá không còn phù hợp với dữ liệu hiện tại.',
          },
        ],
      ),
    );
  }
}
