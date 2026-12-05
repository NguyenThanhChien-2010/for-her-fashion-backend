import {
  DeliveryStatus,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';

import {
  buildOrderInitialState,
  ORDER_MOMO_PAYMENT_TTL_MS,
} from './order-initial-state.rules';

describe('M06 Order Initial State Rules', () => {
  const createdAt = new Date(
    '2026-12-05T09:00:00.000Z',
  );

  it('OS-01 initializes COD correctly', () => {
    expect(
      buildOrderInitialState(
        PaymentMethod.COD,
        createdAt,
      ),
    ).toEqual({
      status: 'AWAITING_CONFIRMATION',
      paymentMethod: PaymentMethod.COD,
      paymentStatus: PaymentStatus.UNPAID,
      deliveryStatus: DeliveryStatus.NOT_SHIPPED,
      paymentExpiresAt: null,
      version: 1,
    });
  });

  it('OS-02 initializes MOMO correctly', () => {
    expect(
      buildOrderInitialState(
        PaymentMethod.MOMO,
        createdAt,
      ),
    ).toEqual({
      status: 'AWAITING_PAYMENT',
      paymentMethod: PaymentMethod.MOMO,
      paymentStatus: PaymentStatus.UNPAID,
      deliveryStatus: DeliveryStatus.NOT_SHIPPED,
      paymentExpiresAt: new Date(
        '2026-12-05T09:15:00.000Z',
      ),
      version: 1,
    });
  });

  it('OS-03 applies exactly 15 minutes to MOMO', () => {
    const result = buildOrderInitialState(
      PaymentMethod.MOMO,
      createdAt,
    );

    expect(ORDER_MOMO_PAYMENT_TTL_MS).toBe(
      900000,
    );

    expect(
      result.paymentExpiresAt?.getTime(),
    ).toBe(createdAt.getTime() + 900000);
  });

  it('OS-04 never assigns a COD payment deadline', () => {
    const result = buildOrderInitialState(
      PaymentMethod.COD,
      createdAt,
    );

    expect(result.paymentExpiresAt).toBeNull();
  });

  it.each([
    PaymentMethod.COD,
    PaymentMethod.MOMO,
  ])(
    'OS-05 creates an unpaid order for %s',
    (method) => {
      expect(
        buildOrderInitialState(
          method,
          createdAt,
        ).paymentStatus,
      ).toBe(PaymentStatus.UNPAID);
    },
  );

  it.each([
    PaymentMethod.COD,
    PaymentMethod.MOMO,
  ])(
    'OS-06 creates an unshipped order for %s',
    (method) => {
      expect(
        buildOrderInitialState(
          method,
          createdAt,
        ).deliveryStatus,
      ).toBe(DeliveryStatus.NOT_SHIPPED);
    },
  );

  it.each([
    PaymentMethod.COD,
    PaymentMethod.MOMO,
  ])(
    'OS-07 starts order version at one for %s',
    (method) => {
      expect(
        buildOrderInitialState(
          method,
          createdAt,
        ).version,
      ).toBe(1);
    },
  );

  it('OS-08 handles expiration across midnight', () => {
    const result = buildOrderInitialState(
      PaymentMethod.MOMO,
      new Date('2026-12-05T23:55:00.000Z'),
    );

    expect(result.paymentExpiresAt).toEqual(
      new Date('2026-12-06T00:10:00.000Z'),
    );
  });

  it('OS-09 handles expiration across years', () => {
    const result = buildOrderInitialState(
      PaymentMethod.MOMO,
      new Date('2026-12-31T23:55:00.000Z'),
    );

    expect(result.paymentExpiresAt).toEqual(
      new Date('2027-01-01T00:10:00.000Z'),
    );
  });

  it.each([
    PaymentMethod.COD,
    PaymentMethod.MOMO,
  ])(
    'OS-10 rejects invalid creation time for %s',
    (method) => {
      expect(() =>
        buildOrderInitialState(
          method,
          new Date(NaN),
        ),
      ).toThrow(RangeError);
    },
  );

  it('OS-11 rejects an unsupported payment method', () => {
    expect(() =>
      buildOrderInitialState(
        'INVALID' as PaymentMethod,
        createdAt,
      ),
    ).toThrow(RangeError);
  });

  it('OS-12 does not mutate the creation date', () => {
    const time = createdAt.getTime();

    buildOrderInitialState(
      PaymentMethod.MOMO,
      createdAt,
    );

    expect(createdAt.getTime()).toBe(time);
  });

  it('OS-13 returns an independent deadline', () => {
    const first = buildOrderInitialState(
      PaymentMethod.MOMO,
      createdAt,
    );

    first.paymentExpiresAt?.setTime(0);

    const second = buildOrderInitialState(
      PaymentMethod.MOMO,
      createdAt,
    );

    expect(second.paymentExpiresAt).toEqual(
      new Date('2026-12-05T09:15:00.000Z'),
    );
  });

  it('OS-14 rejects an overflowing deadline', () => {
    expect(() =>
      buildOrderInitialState(
        PaymentMethod.MOMO,
        new Date(8640000000000000),
      ),
    ).toThrow(RangeError);
  });
});
