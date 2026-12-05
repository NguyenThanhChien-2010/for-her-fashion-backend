import {
  ConflictException,
  InternalServerErrorException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  BirthdayUsageStatus,
  Prisma,
  PromotionType,
} from '@prisma/client';

import type {
  BirthdaySourceVerification,
  MembershipBenefitsService,
} from '../../membership/membership-benefits.service';

import type {
  OrderPlacementTransactionContext,
} from '../placement/order-placement-application.service';

import type {
  PersistedOrder,
} from '../persistence/order-persistence.service';

import {
  OrderPromotionIntegrationService,
} from './order-promotion-integration.service';

describe('M06 Order Promotion Integration', () => {
  const reserveBirthday = jest.fn();

  const membership = {
    reserveBirthday,
  } as unknown as MembershipBenefitsService;

  const service =
    new OrderPromotionIntegrationService(
      membership,
    );

  const tx = {} as Prisma.TransactionClient;

  const clearVerification: BirthdaySourceVerification = {
    sourceCustomerId: 'SOURCE-CUSTOMER-01',
    birthdayYear: 2026,
    status: 'CLEAR',
  };

  const usage = {
    id: 51,
    orderId: 99,
    profileId: 4,
    birthdayYear: 2026,
    status: BirthdayUsageStatus.HELD,
    activeSlot: 1,
  };

  function makeFixture(
    type: PromotionType = PromotionType.NONE,
    productDiscountAmount = 0,
  ): {
    context: OrderPlacementTransactionContext;
    order: PersistedOrder;
  } {
    const isVoucher =
      type === PromotionType.VOUCHER;

    const isMembership =
      type === PromotionType.MEMBER ||
      type === PromotionType.BIRTHDAY;

    const isBirthday =
      type === PromotionType.BIRTHDAY;

    const promotionPercent =
      type === PromotionType.NONE ? 0 : 10;

    const promotionDiscount =
      type === PromotionType.NONE ? 0 : 70000;

    const discountAmount =
      productDiscountAmount + promotionDiscount;

    const totalAmount =
      730000 +
      (productDiscountAmount > 0
        ? 300000
        : 0) -
      discountAmount;

    const metadata = {
      promotionType: type,
      promotionPercent,
      requiresVerification: false,

      voucherCode: isVoucher
        ? 'FORHER10'
        : null,

      ...(isVoucher
        ? {
            voucherId: 1,
            voucherVersion: 2,
          }
        : {}),

      ...(isMembership
        ? {
            membershipTier: 'VIP',
            membershipPolicyVersion: 3,
            memberProfileId: 4,
          }
        : {}),

      ...(isBirthday
        ? {
            birthdayYear: 2026,
          }
        : {}),
    };

    // Isolated fixture: populate only the fields
    // consumed by this integration stage.
    const context = {
      tx,
      placement: {
        userId: 1,
        quoteId: 123,

        snapshot: {
          promotion: {
            ...metadata,
            promotionDiscount,
            productDiscountAmount,
          },

          items: [
            {
              quantity: 2,
              originalUnitPrice: 350000,
              unitPrice: 350000,
              discountPercent: 0,
            },

            ...(productDiscountAmount > 0
              ? [
                  {
                    quantity: 1,
                    originalUnitPrice: 300000,
                    unitPrice: 270000,
                    discountPercent: 10,
                  },
                ]
              : []),
          ],
        },

        financial: {
          promotionDiscountAmount: promotionDiscount,
          productDiscountAmount,
          discountAmount,
          totalAmount,
        },

        revalidatedPromotion: {
          promotion: {
            ...metadata,
            discountAmount: promotionDiscount,
          },
        },
      },
    } as OrderPlacementTransactionContext;

    const order = {
      id: 99,
      userId: 1,
      checkoutQuoteId: 123,
      promotionType: type,
      promotionPercent:
        new Prisma.Decimal(promotionPercent),

      discountAmount:
        new Prisma.Decimal(discountAmount),

      total:
        new Prisma.Decimal(totalAmount),

      voucherId: isVoucher ? 1 : null,
      voucherCode: metadata.voucherCode,

      membershipTierName:
        isMembership ? 'VIP' : null,

      membershipPolicyVersion:
        isMembership ? 3 : null,
    } as PersistedOrder;

    return {
      context,
      order,
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    reserveBirthday.mockResolvedValue(
      usage,
    );
  });

  it.each([
    PromotionType.NONE,
    PromotionType.VOUCHER,
    PromotionType.MEMBER,
  ])(
    'PI-01 does not reserve birthday usage for %s',
    async (type) => {
      const { context, order } =
        makeFixture(type);

      await expect(
        service.apply(context, order),
      ).resolves.toEqual({
        kind: 'NO_RESERVATION',
      });

      expect(
        reserveBirthday,
      ).not.toHaveBeenCalled();
    },
  );

  it('PI-02 rejects a different order customer', async () => {
    const { context, order } =
      makeFixture();

    order.userId = 2;

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );

    expect(
      reserveBirthday,
    ).not.toHaveBeenCalled();
  });

  it('PI-03 rejects a different quote ID', async () => {
    const { context, order } =
      makeFixture();

    order.checkoutQuoteId = 456;

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('PI-04 rejects inconsistent persisted totals', async () => {
    const { context, order } =
      makeFixture();

    order.total = order.total.plus(1);

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('PI-05 rejects mismatched promotion type', async () => {
    const { context, order } =
      makeFixture();

    order.promotionType =
      PromotionType.VOUCHER;

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('PI-06 rejects mismatched voucher metadata', async () => {
    const { context, order } =
      makeFixture(PromotionType.VOUCHER);

    order.voucherId = 2;

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('PI-07 rejects mismatched membership policy', async () => {
    const { context, order } =
      makeFixture(PromotionType.MEMBER);

    order.membershipPolicyVersion = 9;

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('PI-08 rejects missing birthday verification', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    await expect(
      service.apply(context, order),
    ).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'BUSINESS_RULE_VIOLATION',
        details: [
          {
            field: 'birthdayVerification',
            message:
              'Ưu đãi sinh nhật chưa được xác minh đầy đủ.',
          },
        ],
      },
    });

    expect(
      reserveBirthday,
    ).not.toHaveBeenCalled();
  });

  it.each([
    'PENDING',
    'USED',
  ] as const)(
    'PI-09 rejects birthday source status %s',
    async (status) => {
      const { context, order } =
        makeFixture(PromotionType.BIRTHDAY);

      await expect(
        service.apply(context, order, {
          ...clearVerification,
          status,
        }),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(
        reserveBirthday,
      ).not.toHaveBeenCalled();
    },
  );

  it('PI-10 rejects verification for another birthday year', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    await expect(
      service.apply(context, order, {
        ...clearVerification,
        birthdayYear: 2025,
      }),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(
      reserveBirthday,
    ).not.toHaveBeenCalled();
  });

  it('PI-11 rejects an empty source customer ID', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    await expect(
      service.apply(context, order, {
        ...clearVerification,
        sourceCustomerId: '',
      }),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(
      reserveBirthday,
    ).not.toHaveBeenCalled();
  });

  it('PI-12 blocks the known mixed-discount contract mismatch', async () => {
    const { context, order } =
      makeFixture(
        PromotionType.BIRTHDAY,
        30000,
      );

    const originalDiscount =
      order.discountAmount.toString();

    await expect(
      service.apply(
        context,
        order,
        clearVerification,
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(
      reserveBirthday,
    ).not.toHaveBeenCalled();

    expect(order.discountAmount.toString()).toBe(
      originalDiscount,
    );
  });

  it('PI-13 delegates a verified birthday to M09', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    await expect(
      service.apply(
        context,
        order,
        clearVerification,
      ),
    ).resolves.toEqual({
      kind: 'BIRTHDAY_HELD',
      usageId: 51,
    });

    expect(reserveBirthday).toHaveBeenCalledTimes(
      1,
    );

    expect(reserveBirthday).toHaveBeenCalledWith(
      tx,
      order.id,
      {
        userId: 1,
        promotionType: 'BIRTHDAY',
        hasVoucher: false,
        lines: [
          {
            quantity: 2,
            originalUnitPrice: 350000,
            unitPrice: 350000,
            discountPercent: 0,
          },
        ],
        birthdayVerification: clearVerification,
      },
    );
  });

  it('PI-14 preserves the exact transaction client', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    await service.apply(
      context,
      order,
      clearVerification,
    );

    expect(
      reserveBirthday.mock.calls[0][0],
    ).toBe(context.tx);
  });

  it('PI-15 propagates birthday claim conflict', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    const error = new ConflictException(
      'Lượt sinh nhật đã được giữ.',
    );

    reserveBirthday.mockRejectedValueOnce(
      error,
    );

    await expect(
      service.apply(
        context,
        order,
        clearVerification,
      ),
    ).rejects.toBe(error);
  });

  it('PI-16 propagates infrastructure errors', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    const error = new Error(
      'Database unavailable',
    );

    reserveBirthday.mockRejectedValueOnce(
      error,
    );

    await expect(
      service.apply(
        context,
        order,
        clearVerification,
      ),
    ).rejects.toBe(error);
  });

  it.each([
    { orderId: 100 },
    { profileId: 5 },
    { birthdayYear: 2025 },
    { status: BirthdayUsageStatus.RELEASED },
    { status: BirthdayUsageStatus.USED },
    { activeSlot: null },
    { id: 0 },
  ])(
    'PI-17 rejects inconsistent reservation %p',
    async (change) => {
      const { context, order } =
        makeFixture(PromotionType.BIRTHDAY);

      reserveBirthday.mockResolvedValueOnce({
        ...usage,
        ...change,
      });

      await expect(
        service.apply(
          context,
          order,
          clearVerification,
        ),
      ).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    },
  );

  it('PI-18 preserves persisted financial data', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    const before = JSON.stringify(order);

    await service.apply(
      context,
      order,
      clearVerification,
    );

    expect(JSON.stringify(order)).toBe(before);
  });

  it('PI-19 rejects a pending promotion snapshot', async () => {
    const { context, order } =
      makeFixture(PromotionType.BIRTHDAY);

    context.placement.snapshot.promotion.requiresVerification =
      true;

    await expect(
      service.apply(
        context,
        order,
        clearVerification,
      ),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );

    expect(
      reserveBirthday,
    ).not.toHaveBeenCalled();
  });

  it('PI-20 rejects a mismatched revalidated discount', async () => {
    const { context, order } =
      makeFixture(PromotionType.VOUCHER);

    context.placement.revalidatedPromotion.promotion.discountAmount++;

    await expect(
      service.apply(context, order),
    ).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});
