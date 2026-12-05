import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../common/validators/positive-int32-id';

import {
  MAX_VND_AMOUNT,
} from '../../vouchers/voucher.rules';

import type {
  OrderCreateDto,
} from './dto/order-create.dto';

@Injectable()
export class OrderQuoteValidationService {
  async validate(
    tx: Prisma.TransactionClient,
    userId: number,
    input: Readonly<OrderCreateDto>,
  ) {
    // Validate the identifier before accessing Prisma.
    if (
      typeof input.quoteId !== 'string' ||
      !POSITIVE_INT32_ID_PATTERN.test(input.quoteId)
    ) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.VALIDATION_ERROR,
          'Mã báo giá không hợp lệ.',
        ),
      );
    }

    // Explicit customer confirmation is required.
    if (input.confirmed !== true) {
      throw new UnprocessableEntityException(
        apiErrorPayload(
          ErrorCode.BUSINESS_RULE_VIOLATION,
          'Khách hàng chưa xác nhận đặt hàng.',
        ),
      );
    }

    if (
      !Number.isSafeInteger(input.confirmedTotalAmount) ||
      input.confirmedTotalAmount < 0 ||
      input.confirmedTotalAmount > MAX_VND_AMOUNT
    ) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.VALIDATION_ERROR,
          'Số tiền xác nhận không hợp lệ.',
        ),
      );
    }

    // Scope the query to the authenticated customer.
    const quote = await tx.checkoutQuote.findFirst({
      where: {
        id: Number(input.quoteId),
        context: {
          userId,
        },
      },
      include: {
        context: true,
        order: {
          select: {
            id: true,
          },
        },
      },
    });

    if (!quote) {
      throw new NotFoundException(
        apiErrorPayload(
          ErrorCode.NOT_FOUND,
          'Không tìm thấy báo giá thanh toán.',
        ),
      );
    }

    // Never expose another customer's quote.
    if (quote.context.userId !== userId) {
      throw new NotFoundException(
        apiErrorPayload(
          ErrorCode.NOT_FOUND,
          'Không tìm thấy báo giá thanh toán.',
        ),
      );
    }

    // Completed idempotent replay is resolved
    // before this validation.
    if (quote.order !== null) {
      return this.conflict(
        'quote.order',
        'Báo giá đã được sử dụng để tạo đơn hàng.',
      );
    }

    const now = Date.now();

    if (quote.expiresAt.getTime() <= now) {
      return this.conflict(
        'quote.expiresAt',
        'Báo giá thanh toán đã hết hạn. Vui lòng tạo báo giá mới.',
      );
    }

    if (quote.context.expiresAt.getTime() <= now) {
      return this.conflict(
        'context.expiresAt',
        'Phiên thanh toán đã hết hạn. Vui lòng tạo lại phiên thanh toán.',
      );
    }

    if (
      quote.context.source !== 'CART' &&
      quote.context.source !== 'BUY_NOW'
    ) {
      return this.conflict(
        'context.source',
        'Nguồn phiên thanh toán không hợp lệ.',
      );
    }

    // Prisma Decimal -> integer VND.
    const totalAmount = Number(
      quote.totalAmount.toString(),
    );

    if (
      !Number.isSafeInteger(totalAmount) ||
      totalAmount < 0 ||
      totalAmount > MAX_VND_AMOUNT
    ) {
      return this.conflict(
        'quote.totalAmount',
        'Dữ liệu tổng tiền báo giá không hợp lệ.',
      );
    }

    if (totalAmount !== input.confirmedTotalAmount) {
      return this.conflict(
        'confirmedTotalAmount',
        'Tổng tiền đã thay đổi. Vui lòng xác nhận lại.',
      );
    }

    // Preliminary verification guard.
    const snapshot = quote.promotionSnapshot;

    if (
      snapshot === null ||
      typeof snapshot !== 'object' ||
      Array.isArray(snapshot)
    ) {
      return this.conflict(
        'promotionSnapshot',
        'Dữ liệu ưu đãi của báo giá không hợp lệ.',
      );
    }

    if (
      typeof snapshot.requiresVerification !== 'boolean'
    ) {
      return this.conflict(
        'promotionSnapshot.requiresVerification',
        'Trạng thái xác minh của báo giá không hợp lệ.',
      );
    }

    if (snapshot.requiresVerification) {
      throw new UnprocessableEntityException(
        apiErrorPayload(
          ErrorCode.BUSINESS_RULE_VIOLATION,
          'Ưu đãi đang chờ xác minh. Vui lòng kiểm tra lại báo giá.',
          [
            {
              field: 'promotionSnapshot.requiresVerification',
              message: 'Ưu đãi chưa được xác minh.',
            },
          ],
        ),
      );
    }

    // Read-only validation.
    // No order creation, inventory deduction,
    // promotion reservation or external API call.
    return quote;
  }

  private conflict(
    field: string,
    message: string,
  ): never {
    throw new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        message,
        [
          {
            field,
            message,
          },
        ],
      ),
    );
  }
}
