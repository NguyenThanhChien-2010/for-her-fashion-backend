import { buildOrderFinancials } from '../financial/order-discount-allocation.rules';
import type { OrderFinancialResult } from '../financial/order-financial.types';

import {
  ConflictException,
  Injectable,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import type {
  OrderCreateDto,
} from './dto/order-create.dto';

import {
  OrderQuoteValidationService,
} from './order-quote-validation.service';

import {
  validateOrderSnapshot,
} from './snapshot/order-snapshot.validator';

import type {
  ValidatedOrderSnapshot,
} from './snapshot/order-snapshot.types';

import {
  assertOrderContextMatches,
} from './revalidation/order-context.validator';

import {
  OrderPriceRevalidationService,
} from './revalidation/order-price-revalidation.service';

import type {
  PreparedOrderCheckout,
} from './revalidation/order-price-revalidation.service';

import {
  OrderPromotionRevalidationService,
} from './revalidation/order-promotion-revalidation.service';

import type {
  RevalidatedOrderPromotion,
} from './revalidation/order-promotion-revalidation.service';

export type ValidatedPlacementQuote = Awaited<
  ReturnType<OrderQuoteValidationService['validate']>
>;

export interface ValidatedOrderPlacement {
  userId: number;
  quoteId: number;
  contextId: number;

  quote: ValidatedPlacementQuote;

  snapshot: ValidatedOrderSnapshot;

  prepared: PreparedOrderCheckout;

  revalidatedPromotion: RevalidatedOrderPromotion;

  financial: OrderFinancialResult;
}

@Injectable()
export class OrderPlacementValidationService {
  constructor(
    private readonly quoteValidation:
      OrderQuoteValidationService,

    private readonly priceRevalidation:
      OrderPriceRevalidationService,

    private readonly promotionRevalidation:
      OrderPromotionRevalidationService,
  ) {}

  async validate(
    tx: Prisma.TransactionClient,
    userId: number,
    input: Readonly<OrderCreateDto>,
  ): Promise<ValidatedOrderPlacement> {
    // 1. Validate the persisted checkout quote.
    const quote = await this.quoteValidation.validate(
      tx,
      userId,
      input,
    );

    // 2. Validate and normalize persisted snapshots.
    const snapshot = validateOrderSnapshot({
      source: quote.context.source,

      itemsSnapshot: quote.itemsSnapshot,

      promotionSnapshot:
        quote.promotionSnapshot,

      subtotal: Number(
        quote.subtotal.toString(),
      ),

      discountAmount: Number(
        quote.discountAmount.toString(),
      ),

      shippingFee: Number(
        quote.shippingFee.toString(),
      ),

      totalAmount: Number(
        quote.totalAmount.toString(),
      ),
    });

    // 3. Ensure the quote contains the same
    // checkout line identities and quantities.
    assertOrderContextMatches(
      snapshot.promotion.source,
      quote.context.items,
      snapshot.items,
    );

    // 4. Re-read current prices and stock
    // using the same transaction client.
    const prepared =
      await this.priceRevalidation.revalidate(
        tx,
        userId,
        quote.contextId,
        snapshot,
      );

    this.assertNotExpired(
      quote,
      prepared,
    );

    // 5. Re-evaluate the selected promotion.
    const revalidatedPromotion =
      await this.promotionRevalidation.revalidate(
        tx,
        userId,
        prepared,
        snapshot,
      );

    // 6. Recheck expiration after all asynchronous
    // validation operations have completed.
    this.assertNotExpired(
      quote,
      prepared,
    );

    // 7. Ensure the final payable amount remains
    // identical to the customer's confirmation.
    if (
      revalidatedPromotion.totals.totalAmount !==
        input.confirmedTotalAmount ||
      revalidatedPromotion.totals.totalAmount !==
        snapshot.totalAmount
    ) {
      return this.conflict(
        'confirmedTotalAmount',
      );
    }

    // 8. Verify financial consistency and allocate
    // all discounts into individual order lines.
    const financial = buildOrderFinancials(snapshot);

    if (
      financial.totalAmount !== input.confirmedTotalAmount ||
      financial.totalAmount !==
        revalidatedPromotion.totals.totalAmount ||
      financial.promotionDiscountAmount !==
        revalidatedPromotion.promotion.discountAmount
    ) {
      return this.conflict('financial');
    }

    // Ensure the quote is still valid before returning
    // the complete placement data to the next operation.
    this.assertNotExpired(quote, prepared);

    return {
      userId,

      quoteId: quote.id,
      contextId: quote.contextId,

      quote,
      snapshot,
      prepared,
      revalidatedPromotion,
      financial,
    };
  }

  private assertNotExpired(
    quote: ValidatedPlacementQuote,
    prepared: PreparedOrderCheckout,
  ): void {
    const now = Date.now();

    if (
      quote.expiresAt.getTime() <= now
    ) {
      return this.conflict(
        'quote.expiresAt',
      );
    }

    if (
      quote.context.expiresAt.getTime() <= now ||
      prepared.expiresAt.getTime() <= now
    ) {
      return this.conflict(
        'context.expiresAt',
      );
    }
  }

  private conflict(field: string): never {
    throw new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        'Báo giá đã thay đổi hoặc hết hạn. Vui lòng tạo báo giá mới.',
        [
          {
            field,
            message: 'Báo giá thanh toán không còn hợp lệ.',
          },
        ],
      ),
    );
  }
}
