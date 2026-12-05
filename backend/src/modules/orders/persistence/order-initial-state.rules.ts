import {
  DeliveryStatus,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';

export const ORDER_MOMO_PAYMENT_TTL_MS =
  15 * 60 * 1000;

export const ORDER_INITIAL_VERSION = 1;

export const ORDER_INITIAL_STATUS = {
  COD: 'AWAITING_CONFIRMATION',
  MOMO: 'AWAITING_PAYMENT',
} as const;

export type OrderInitialStatus =
  (typeof ORDER_INITIAL_STATUS)[
    keyof typeof ORDER_INITIAL_STATUS
  ];

export interface OrderInitialState {
  status: OrderInitialStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  paymentExpiresAt: Date | null;
  version: number;
}

export function buildOrderInitialState(
  paymentMethod: PaymentMethod,
  createdAt: Date,
): OrderInitialState {
  if (
    !(createdAt instanceof Date) ||
    !Number.isFinite(createdAt.getTime())
  ) {
    throw new RangeError(
      'Invalid order creation date.',
    );
  }

  const base = {
    paymentStatus: PaymentStatus.UNPAID,
    deliveryStatus: DeliveryStatus.NOT_SHIPPED,
    version: ORDER_INITIAL_VERSION,
  };

  switch (paymentMethod) {
    case PaymentMethod.COD:
      return {
        ...base,
        status: ORDER_INITIAL_STATUS.COD,
        paymentMethod,
        paymentExpiresAt: null,
      };

    case PaymentMethod.MOMO: {
      const paymentExpiresAt = new Date(
        createdAt.getTime() +
          ORDER_MOMO_PAYMENT_TTL_MS,
      );

      if (
        !Number.isFinite(
          paymentExpiresAt.getTime(),
        )
      ) {
        throw new RangeError(
          'Invalid payment expiration date.',
        );
      }

      return {
        ...base,
        status: ORDER_INITIAL_STATUS.MOMO,
        paymentMethod,
        paymentExpiresAt,
      };
    }

    default:
      throw new RangeError(
        'Unsupported order payment method.',
      );
  }
}
