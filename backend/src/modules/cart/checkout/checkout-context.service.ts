import {
  ConflictException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../../common/errors/api-error';
import {
  hashIdempotencyRequest,
  IdempotencyService,
} from '../../../common/services/idempotency.service';
import {
  cartItemSelect,
  cartVariantSelect,
  toCartItem,
} from '../cart-item.mapper';
import type { CartAddDto } from '../dto/cart-add.dto';

const CHECKOUT_CONTEXT_TTL_MS = 30 * 60 * 1000;

export type CheckoutSource = 'CART' | 'BUY_NOW';
type CheckoutItem = ReturnType<typeof toCartItem>;

@Injectable()
export class CheckoutContextService {
  constructor(private readonly idempotency: IdempotencyService) {}

  createFromCart(userId: number, key: string) {
    return this.idempotency.execute(
      String(userId),
      key,
      'POST /checkout/cart-contexts',
      async (tx) => {
        const selected = await tx.cartItem.findMany({
          where: { cart: { userId }, selected: true },
          orderBy: { id: 'asc' },
          select: cartItemSelect,
        });
        if (selected.length === 0) {
          throw new UnprocessableEntityException(
            apiErrorPayload(
              ErrorCode.BUSINESS_RULE_VIOLATION,
              'Hãy chọn ít nhất một dòng giỏ hàng để thanh toán.',
            ),
          );
        }

        const data = await this.createContext(
          tx,
          userId,
          'CART',
          selected.map(toCartItem),
        );
        return { statusCode: HttpStatus.CREATED, data };
      },
      hashIdempotencyRequest({}),
    );
  }

  createBuyNow(userId: number, key: string, input: CartAddDto) {
    const variantId = Number(input.variantId);
    const { quantity } = input;
    return this.idempotency.execute(
      String(userId),
      key,
      'POST /checkout/buy-now-contexts',
      async (tx) => {
        const variant = await tx.productVariant.findFirst({
          where: {
            id: variantId,
            isActive: true,
            product: { status: ProductStatus.ACTIVE },
          },
          select: cartVariantSelect,
        });
        if (!variant) {
          throw new NotFoundException(
            apiErrorPayload(
              ErrorCode.NOT_FOUND,
              'Biến thể không tồn tại hoặc không còn được bán.',
            ),
          );
        }

        // Phiên Mua ngay có một dòng, với ID dòng lấy theo ID biến thể trong phiên.
        const item = toCartItem({
          id: variant.id,
          variant,
          quantity,
          selected: true,
        });
        const data = await this.createContext(tx, userId, 'BUY_NOW', [item]);
        return { statusCode: HttpStatus.CREATED, data };
      },
      hashIdempotencyRequest({ variantId, quantity }),
    );
  }

  private async createContext(
    tx: Prisma.TransactionClient,
    userId: number,
    source: CheckoutSource,
    items: CheckoutItem[],
  ) {
    const details = items.flatMap((item, index) =>
      item.ineligibleReason === null
        ? []
        : [
            {
              field: `items.${index}.quantity`,
              message: `${item.sku}: ${item.ineligibleReason}`,
            },
          ],
    );
    if (details.length > 0) {
      throw new ConflictException({
        code: 'INSUFFICIENT_STOCK',
        message: 'Có sản phẩm không thể thanh toán. Vui lòng kiểm tra lại.',
        details,
      });
    }

    const context = await tx.checkoutContext.create({
      data: {
        userId,
        source,
        items,
        expiresAt: new Date(Date.now() + CHECKOUT_CONTEXT_TTL_MS),
      },
      select: { id: true, expiresAt: true },
    });
    return {
      id: String(context.id),
      source,
      items,
      expiresAt: context.expiresAt.toISOString(),
    };
  }
}
