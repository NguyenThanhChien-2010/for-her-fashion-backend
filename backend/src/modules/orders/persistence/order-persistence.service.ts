import {
  ConflictException,
  Injectable,
} from '@nestjs/common';

import {
  Prisma,
  StatusSource,
} from '@prisma/client';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import type {
  OrderPlacementTransactionContext,
} from '../placement/order-placement-application.service';

import {
  buildOrderPersistenceData,
} from './order-persistence.mapper';

export const orderPersistenceInclude = {
  items: {
    orderBy: {
      id: 'asc',
    },
  },
  statusHistory: {
    orderBy: {
      id: 'asc',
    },
  },
} satisfies Prisma.OrderInclude;

export type PersistedOrder =
  Prisma.OrderGetPayload<{
    include: typeof orderPersistenceInclude;
  }>;

type PersistenceConflict =
  | 'checkoutQuoteId'
  | 'idempotencyKey'
  | 'code';

function identifyUniqueConflict(
  error: Prisma.PrismaClientKnownRequestError,
): PersistenceConflict | null {
  if (error.code !== 'P2002') {
    return null;
  }

  const target = error.meta?.target;

  if (Array.isArray(target)) {
    const fields = target.filter(
      (value): value is string =>
        typeof value === 'string',
    );

    if (fields.length !== target.length) {
      return null;
    }

    if (
      fields.length === 1 &&
      fields[0] === 'checkoutQuoteId'
    ) {
      return 'checkoutQuoteId';
    }

    if (
      fields.length === 2 &&
      fields.includes('userId') &&
      fields.includes('idempotencyKey')
    ) {
      return 'idempotencyKey';
    }

    if (
      fields.length === 1 &&
      fields[0] === 'code'
    ) {
      return 'code';
    }

    return null;
  }

  if (typeof target !== 'string') {
    return null;
  }

  switch (target) {
    case 'checkoutQuoteId':
    case 'orders_checkoutQuoteId_key':
      return 'checkoutQuoteId';

    case 'orders_userId_idempotencyKey_key':
      return 'idempotencyKey';

    case 'code':
    case 'orders_code_key':
      return 'code';

    default:
      return null;
  }
}

@Injectable()
export class OrderPersistenceService {
  /**
   * Persist an already validated placement.
   *
   * The caller owns the transaction.
   * This service must not independently commit,
   * create external requests or deduct inventory.
   */
  async create(
    context: Readonly<OrderPlacementTransactionContext>,
  ): Promise<PersistedOrder> {
    const {
      tx,
      placement,
      identity,
    } = context;

    const createdAt = new Date();

    const data = buildOrderPersistenceData({
      placement,
      identity,
      createdAt,
    });

    const history:
      Prisma.OrderStatusHistoryUncheckedCreateWithoutOrderInput =
      {
        fromStatus: null,
        toStatus: data.status,
        source: StatusSource.CUSTOMER,
        actorId: placement.userId,
        note: 'Khách hàng tạo đơn hàng.',
        createdAt,
      };

    try {
      return await tx.order.create({
        data: {
          ...data,
          statusHistory: {
            create: history,
          },
        },
        include: orderPersistenceInclude,
      });
    } catch (error) {
      if (
        error instanceof
        Prisma.PrismaClientKnownRequestError
      ) {
        const field = identifyUniqueConflict(error);

        if (field !== null) {
          return this.conflict(field);
        }
      }

      throw error;
    }
  }

  private conflict(
    field: PersistenceConflict,
  ): never {
    const messages: Record<
      PersistenceConflict,
      string
    > = {
      checkoutQuoteId:
        'Báo giá đã được sử dụng để tạo đơn hàng.',

      idempotencyKey:
        'Yêu cầu đặt hàng đã được sử dụng.',

      code:
        'Mã đơn hàng bị trùng. Vui lòng thử lại.',
    };

    const message = messages[field];

    throw new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        message,
        [
          {
            field:
              field === 'checkoutQuoteId'
                ? 'quote.order'
                : field,
            message,
          },
        ],
      ),
    );
  }
}
