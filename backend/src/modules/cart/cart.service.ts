import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, ProductStatus, SyncState } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import {
  hashIdempotencyRequest,
  IdempotencyService,
} from '../../common/services/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { cartItemSelect, toCartItem } from './cart-item.mapper';
import type { CartAddDto } from './dto/cart-add.dto';
import type {
  CartDeleteDto,
  CartQuantityDto,
  CartSelectionDto,
} from './dto/cart-mutation.dto';

const cartIdentitySelect = { id: true, version: true } as const;
const cartTransactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
};

const cartSelect = {
  id: true,
  version: true,
  items: {
    orderBy: { id: 'asc' },
    select: cartItemSelect,
  },
} satisfies Prisma.CartSelect;

type CartRecord = Prisma.CartGetPayload<{ select: typeof cartSelect }>;

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async getForUser(userId: number) {
    const where = { userId };
    // Đọc phiên bản giỏ và các dòng hàng trong cùng một snapshot.
    const readCart = () =>
      this.prisma.$transaction(
        (tx) => tx.cart.findUnique({ where, select: cartSelect }),
        cartTransactionOptions,
      );

    let cart = await readCart();
    if (!cart) {
      try {
        cart = await this.prisma.cart.create({
          data: { userId },
          select: cartSelect,
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        ) {
          throw error;
        }

        // Một yêu cầu khác đã tạo giỏ cho cùng tài khoản.
        cart = await readCart();
        if (!cart) throw error;
      }
    }

    return this.toCart(cart);
  }

  addItem(userId: number, key: string, input: CartAddDto) {
    const variantId = Number(input.variantId);
    const { quantity } = input;
    return this.idempotency.execute(
      String(userId),
      key,
      'POST /me/cart/items',
      async (tx) => {
        const cart = await this.addItemToCart(tx, userId, variantId, quantity);
        return { statusCode: 200, data: this.toCart(cart) };
      },
      hashIdempotencyRequest({ variantId, quantity }),
    );
  }

  updateQuantity(userId: number, itemId: number, input: CartQuantityDto) {
    return this.prisma.$transaction(
      (tx) =>
        this.changeCart(tx, userId, input.version, async (cartId) => {
          const where = { id: itemId, cartId };
          const item = await tx.cartItem.findUnique({
            where,
            select: { variantId: true },
          });
          if (!item) throw this.cartItemNotFound();

          await this.assertVariantStock(tx, item.variantId, input.quantity);
          await tx.cartItem.update({
            where,
            data: { quantity: input.quantity, version: { increment: 1 } },
          });
        }),
      cartTransactionOptions,
    );
  }

  updateSelection(userId: number, input: CartSelectionDto) {
    const selectedIds = input.selectedItemIds.map(Number);
    return this.prisma.$transaction(
      (tx) =>
        this.changeCart(tx, userId, input.version, async (cartId) => {
          const selectedRows = { cartId, id: { in: selectedIds } };
          if (selectedIds.length > 0) {
            const count = await tx.cartItem.count({ where: selectedRows });
            if (count !== selectedIds.length) throw this.cartItemNotFound();

            await tx.cartItem.updateMany({
              where: { ...selectedRows, selected: false },
              data: { selected: true, version: { increment: 1 } },
            });
          }

          await tx.cartItem.updateMany({
            where: { cartId, id: { notIn: selectedIds }, selected: true },
            data: { selected: false, version: { increment: 1 } },
          });
        }),
      cartTransactionOptions,
    );
  }

  bulkDelete(userId: number, key: string, input: CartDeleteDto) {
    const { version, confirmed } = input;
    if (!confirmed) {
      throw new UnprocessableEntityException(
        apiErrorPayload(
          ErrorCode.BUSINESS_RULE_VIOLATION,
          'Bạn cần xác nhận trước khi xóa sản phẩm khỏi giỏ hàng.',
        ),
      );
    }

    const itemIds = input.itemIds.map(Number);
    return this.idempotency.execute(
      String(userId),
      key,
      'POST /me/cart/items/bulk-delete',
      async (tx) => {
        const data = await this.changeCart(tx, userId, version, async (cartId) => {
          const result = await tx.cartItem.deleteMany({
            where: { cartId, id: { in: itemIds } },
          });
          if (result.count !== itemIds.length) throw this.cartItemNotFound();
        });
        return { statusCode: 200, data };
      },
      hashIdempotencyRequest({ version, itemIds, confirmed }),
    );
  }

  private async addItemToCart(
    tx: Prisma.TransactionClient,
    userId: number,
    variantId: number,
    quantity: number,
  ): Promise<CartRecord> {
    const cart =
      (await tx.cart.findUnique({ where: { userId }, select: cartIdentitySelect })) ??
      (await tx.cart.create({ data: { userId }, select: cartIdentitySelect }));
    const where = { cartId_variantId: { cartId: cart.id, variantId } };
    const existing = await tx.cartItem.findUnique({
      where,
      select: { quantity: true },
    });
    const total = (existing?.quantity ?? 0) + quantity;
    await this.assertVariantStock(tx, variantId, total);
    await this.bumpCartVersion(tx, userId, cart.id, cart.version);

    await tx.cartItem.upsert({
      where,
      create: { cartId: cart.id, variantId, quantity: total },
      update: { quantity: total, version: { increment: 1 } },
    });
    return tx.cart.findUniqueOrThrow({ where: { userId }, select: cartSelect });
  }

  private async assertVariantStock(
    tx: Prisma.TransactionClient,
    variantId: number,
    quantity: number,
  ): Promise<void> {
    const variant = await tx.productVariant.findFirst({
      where: {
        id: variantId,
        isActive: true,
        product: { status: ProductStatus.ACTIVE },
      },
      select: { inventory: { select: { quantity: true, syncStatus: true } } },
    });
    if (!variant) {
      throw new NotFoundException(
        apiErrorPayload(
          ErrorCode.NOT_FOUND,
          'Biến thể không tồn tại hoặc không còn được bán.',
        ),
      );
    }

    const stock = variant.inventory;
    if (stock?.syncStatus !== SyncState.CONFIRMED || quantity > stock.quantity) {
      throw new ConflictException({
        code: 'INSUFFICIENT_STOCK',
        message: 'Số lượng yêu cầu vượt tồn bán hoặc tồn kho chưa được xác nhận.',
      });
    }
  }

  private async changeCart(
    tx: Prisma.TransactionClient,
    userId: number,
    expectedVersion: number,
    change: (cartId: number) => Promise<void>,
  ) {
    const cart = await tx.cart.findUnique({
      where: { userId },
      select: cartIdentitySelect,
    });
    if (!cart) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Giỏ hàng không tồn tại.'),
      );
    }
    if (cart.version !== expectedVersion) throw this.versionConflict();

    await this.bumpCartVersion(tx, userId, cart.id, expectedVersion);
    await change(cart.id);

    const updated = await tx.cart.findUniqueOrThrow({
      where: { userId },
      select: cartSelect,
    });
    return this.toCart(updated);
  }

  private async bumpCartVersion(
    tx: Prisma.TransactionClient,
    userId: number,
    cartId: number,
    version: number,
  ): Promise<void> {
    // Chỉ cập nhật nếu giỏ vẫn ở phiên bản đã dùng để tính số lượng.
    const update = await tx.cart.updateMany({
      where: { id: cartId, userId, version },
      data: { version: { increment: 1 } },
    });
    if (update.count !== 1) throw this.versionConflict();
  }

  private versionConflict(): ConflictException {
    return new ConflictException(
      apiErrorPayload(
        ErrorCode.VERSION_CONFLICT,
        'Giỏ hàng vừa thay đổi. Vui lòng tải lại và thử lại.',
      ),
    );
  }

  private cartItemNotFound(): NotFoundException {
    return new NotFoundException(
      apiErrorPayload(ErrorCode.NOT_FOUND, 'Không tìm thấy dòng hàng trong giỏ.'),
    );
  }

  private toCart(cart: CartRecord) {
    const items = cart.items.map(toCartItem);
    let subtotal = 0;
    let totalAmount = 0;

    for (const item of items) {
      if (item.selected) {
        subtotal += item.originalUnitPrice * item.quantity;
        totalAmount += item.lineTotal;
      }
    }

    return {
      id: String(cart.id),
      version: cart.version,
      items,
      subtotal,
      discountAmount: subtotal - totalAmount,
      shippingFee: null,
      shippingFeeStatus: 'PENDING' as const,
      totalAmount,
    };
  }
}
