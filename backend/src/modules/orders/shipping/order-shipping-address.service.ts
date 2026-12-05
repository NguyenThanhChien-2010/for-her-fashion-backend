import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  buildOrderShippingAddress,
} from './order-shipping-address.rules';

import type {
  OrderShippingAddress,
} from './order-shipping-address.rules';

@Injectable()
export class OrderShippingAddressService {
  async resolve(
    tx: Prisma.TransactionClient,
    userId: number,
    address: unknown,
  ): Promise<OrderShippingAddress> {
    if (
      !Number.isSafeInteger(userId) ||
      userId < 1 ||
      userId > 2_147_483_647
    ) {
      throw new UnauthorizedException(
        apiErrorPayload(
          ErrorCode.UNAUTHORIZED,
          'Tài khoản xác thực không hợp lệ.',
        ),
      );
    }

    const user = await tx.user.findUnique({
      where: {
        id: userId,
      },

      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        role: true,
        status: true,
      },
    });

    if (!user || user.id !== userId) {
      throw new UnauthorizedException(
        apiErrorPayload(
          ErrorCode.UNAUTHORIZED,
          'Không tìm thấy tài khoản xác thực.',
        ),
      );
    }

    if (
      user.role !== 'CUSTOMER' ||
      user.status !== 'ACTIVE' ||
      user.emailVerifiedAt == null
    ) {
      throw new ForbiddenException(
        apiErrorPayload(
          ErrorCode.FORBIDDEN,
          'Tài khoản chưa đủ điều kiện đặt hàng.',
        ),
      );
    }

    return buildOrderShippingAddress(
      address,
      user.email,
    );
  }
}
