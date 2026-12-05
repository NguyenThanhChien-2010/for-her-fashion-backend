import {
  ConflictException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { PromotionType } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import type {
  CheckoutPromotionResult,
  CheckoutPromotionService,
} from '../../checkout/checkout-promotion.service';

import {
  validateOrderSnapshot,
} from '../snapshot/order-snapshot.validator';

import {
  OrderPromotionRevalidationService,
} from './order-promotion-revalidation.service';

import type {
  PreparedOrderCheckout,
} from './order-price-revalidation.service';

import type {
  ValidatedOrderSnapshot,
} from '../snapshot/order-snapshot.types';

describe('M06 Order Promotion Revalidation', () => {
  let service: OrderPromotionRevalidationService;

  const evaluate = jest.fn();

  const createOrder = jest.fn();
  const createBirthdayUsage = jest.fn();
  const updateInventory = jest.fn();
  const createOutbox = jest.fn();
  const createQuote = jest.fn();

  const tx = {
    order: {
      create: createOrder,
    },
    birthdayUsage: {
      create: createBirthdayUsage,
    },
    inventory: {
      update: updateInventory,
    },
    syncOutbox: {
      create: createOutbox,
    },
    checkoutQuote: {
      create: createQuote,
    },
  } as unknown as Prisma.TransactionClient;

  const userId = 7;

  function makeItem() {
    return {
      id: '1',
      variantId: '1',
      productId: '10',
      productName: 'Local product',
      slug: 'local-product',
      sku: 'LOCAL-SKU-001',

      color: {
        id: '1',
        name: 'Red',
        hex: '#FF0000',
      },

      size: {
        code: 'M',
        label: 'Medium',
      },

      images: [],

      quantity: 2,
      selected: true,
      eligible: true,

      availableQuantity: 10,
      availability: 'AVAILABLE' as const,
      ineligibleReason: null,

      originalUnitPrice: 350_000,
      discountPercent: 0,
      unitPrice: 350_000,
      lineTotal: 700_000,
    };
  }

  function makePrepared(): PreparedOrderCheckout {
    return {
      contextId: 12,
      source: 'BUY_NOW',
      expiresAt: new Date(Date.now() + 60_000),

      items: [makeItem()],

      subtotal: 700_000,
      merchandiseSubtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    };
  }

  function makeNone(): CheckoutPromotionResult {
    return {
      promotionType: PromotionType.NONE,
      promotionPercent: 0,
      discountAmount: 0,
      requiresVerification: false,
      voucherCode: null,
    };
  }

  function makeVoucher(): CheckoutPromotionResult {
    return {
      promotionType: PromotionType.VOUCHER,
      promotionPercent: 10,
      discountAmount: 70_000,
      requiresVerification: false,
      voucherCode: 'FORHER10',
      voucherId: 1,
      voucherVersion: 1,
    };
  }

  function makeMember(): CheckoutPromotionResult {
    return {
      promotionType: PromotionType.MEMBER,
      promotionPercent: 15,
      discountAmount: 105_000,
      requiresVerification: false,
      voucherCode: null,
      membershipTier: 'SUPER_VIP',
      membershipPolicyVersion: 1,
      memberProfileId: 1,
    };
  }

  function makeBirthday(): CheckoutPromotionResult {
    return {
      ...makeMember(),

      promotionType: PromotionType.BIRTHDAY,
      promotionPercent: 20,
      discountAmount: 140_000,
      birthdayYear: 2026,
    };
  }

  function makeSnapshot(
    result: CheckoutPromotionResult = makeNone(),
  ): ValidatedOrderSnapshot {
    return validateOrderSnapshot({
      source: 'BUY_NOW',

      itemsSnapshot: [makeItem()],

      promotionSnapshot: {
        snapshotVersion: 1,
        source: 'BUY_NOW',

        promotionType: result.promotionType,
        promotionPercent: result.promotionPercent,
        promotionDiscount: result.discountAmount,

        productDiscountAmount: 0,
        merchandiseSubtotal: 700_000,

        requiresVerification:
          result.requiresVerification,

        voucherCode: result.voucherCode,

        ...(result.voucherId !== undefined
          ? {
              voucherId: result.voucherId,
            }
          : {}),

        ...(result.voucherVersion !== undefined
          ? {
              voucherVersion:
                result.voucherVersion,
            }
          : {}),

        ...(result.membershipTier !== undefined
          ? {
              membershipTier:
                result.membershipTier,

              membershipPolicyVersion:
                result.membershipPolicyVersion,

              memberProfileId:
                result.memberProfileId,
            }
          : {}),

        ...(result.birthdayYear != null
          ? {
              birthdayYear:
                result.birthdayYear,
            }
          : {}),

        paymentMethod: 'COD',

        address: {
          recipientName: 'Local Customer',
          phone: '0901234567',
          addressLine: 'Local test address',
          email: 'customer@example.test',
          province: 'TP.HCM',
          ward: null,
          district: null,
          postalCode: null,
        },
      },

      subtotal: 700_000,
      discountAmount: result.discountAmount,
      shippingFee: 30_000,

      totalAmount:
        730_000 - result.discountAmount,
    });
  }

  beforeEach(() => {
    jest.resetAllMocks();

    const promotions = {
      evaluate,
    } as unknown as CheckoutPromotionService;

    service = new OrderPromotionRevalidationService(
      promotions,
    );

    evaluate.mockResolvedValue(makeNone());
  });

  afterEach(() => {
    expect(createOrder).not.toHaveBeenCalled();

    expect(createBirthdayUsage)
      .not.toHaveBeenCalled();

    expect(updateInventory)
      .not.toHaveBeenCalled();

    expect(createOutbox)
      .not.toHaveBeenCalled();

    expect(createQuote)
      .not.toHaveBeenCalled();
  });

  it.each([
    ['NONE', makeNone(), 730_000],
    ['VOUCHER', makeVoucher(), 660_000],
    ['MEMBER', makeMember(), 625_000],
    ['BIRTHDAY', makeBirthday(), 590_000],
  ] as const)(
    'RV-01 accepts matching %s promotion results',
    async (_name, current, totalAmount) => {
      evaluate.mockResolvedValue(current);

      const prepared = makePrepared();

      const result = await service.revalidate(
        tx,
        userId,
        prepared,
        makeSnapshot(current),
      );

      expect(result.promotion).toEqual(
        current,
      );

      expect(result.totals).toEqual({
        subtotal: 700_000,
        merchandiseSubtotal: 700_000,
        discountAmount: current.discountAmount,
        shippingFee: 30_000,
        totalAmount,
      });

      expect(evaluate).toHaveBeenCalledTimes(1);

      expect(evaluate).toHaveBeenCalledWith(
        {
          promotionType:
            current.promotionType,

          voucherCode:
            current.voucherCode,
        },

        700_000,

        tx,

        {
          userId,
          lines: prepared.items,
        },
      );
    },
  );

  it('RV-02 rejects a pending quote before promotion evaluation', async () => {
    const snapshot = makeSnapshot(
      makeBirthday(),
    );

    snapshot.promotion.requiresVerification =
      true;

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        snapshot,
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(evaluate).not.toHaveBeenCalled();
  });

  it('RV-03 rejects a newly pending birthday evaluation', async () => {
    evaluate.mockResolvedValue({
      ...makeBirthday(),

      promotionPercent: 0,
      discountAmount: 0,
      requiresVerification: true,
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(makeBirthday()),
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it.each([
    PromotionType.VOUCHER,
    PromotionType.MEMBER,
    PromotionType.BIRTHDAY,
  ])(
    'RV-04 converts unavailable %s into a quote conflict',
    async (promotionType) => {
      const current =
        promotionType === PromotionType.VOUCHER
          ? makeVoucher()
          : promotionType === PromotionType.MEMBER
            ? makeMember()
            : makeBirthday();

      evaluate.mockRejectedValue(
        new UnprocessableEntityException(
          'Promotion is unavailable',
        ),
      );

      await expect(
        service.revalidate(
          tx,
          userId,
          makePrepared(),
          makeSnapshot(current),
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );

      expect(evaluate).toHaveBeenCalledTimes(1);
    },
  );

  it('RV-05 preserves infrastructure errors', async () => {
    const error = new Error(
      'Database connection failed',
    );

    evaluate.mockRejectedValue(error);

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(),
      ),
    ).rejects.toBe(error);
  });

  it('RV-06 preserves service unavailable errors', async () => {
    const error =
      new ServiceUnavailableException(
        'Source unavailable',
      );

    evaluate.mockRejectedValue(error);

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(),
      ),
    ).rejects.toBe(error);
  });

  it('RV-07 rejects a changed promotion type', async () => {
    evaluate.mockResolvedValue(
      makeMember(),
    );

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(makeVoucher()),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    ['promotionPercent', 12],
    ['discountAmount', 60_000],
    ['voucherCode', 'OTHER10'],
    ['voucherId', 2],
    ['voucherVersion', 2],
  ] as const)(
    'RV-08 rejects changed voucher %s',
    async (field, value) => {
      evaluate.mockResolvedValue({
        ...makeVoucher(),

        [field]: value,
      });

      await expect(
        service.revalidate(
          tx,
          userId,
          makePrepared(),
          makeSnapshot(makeVoucher()),
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it.each([
    ['membershipTier', 'VIP'],
    ['membershipPolicyVersion', 2],
    ['memberProfileId', 2],
    ['promotionPercent', 10],
    ['discountAmount', 70_000],
  ] as const)(
    'RV-09 rejects changed member %s',
    async (field, value) => {
      evaluate.mockResolvedValue({
        ...makeMember(),

        [field]: value,
      });

      await expect(
        service.revalidate(
          tx,
          userId,
          makePrepared(),
          makeSnapshot(makeMember()),
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it.each([
    ['birthdayYear', 2025],
    ['birthdayYear', null],
    ['memberProfileId', null],
  ] as const)(
    'RV-10 rejects changed birthday %s: %p',
    async (field, value) => {
      evaluate.mockResolvedValue({
        ...makeBirthday(),

        [field]: value,
      });

      await expect(
        service.revalidate(
          tx,
          userId,
          makePrepared(),
          makeSnapshot(makeBirthday()),
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('RV-11 rejects leaked membership metadata in NONE', async () => {
    evaluate.mockResolvedValue({
      ...makeNone(),

      membershipTier: 'VIP',
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('RV-12 rejects mixed voucher and membership metadata', async () => {
    evaluate.mockResolvedValue({
      ...makeMember(),

      voucherId: 1,
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(makeMember()),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    'subtotal',
    'discountAmount',
    'shippingFee',
    'totalAmount',
  ] as const)(
    'RV-13 rejects inconsistent final %s',
    async (field) => {
      const snapshot = makeSnapshot();

      snapshot[field]++;

      await expect(
        service.revalidate(
          tx,
          userId,
          makePrepared(),
          snapshot,
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('RV-14 rejects a changed merchandise subtotal before evaluation', async () => {
    const prepared = {
      ...makePrepared(),

      merchandiseSubtotal: 800_000,
    };

    await expect(
      service.revalidate(
        tx,
        userId,
        prepared,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(evaluate).not.toHaveBeenCalled();
  });

  it('RV-15 rejects a changed checkout source before evaluation', async () => {
    const prepared: PreparedOrderCheckout = {
      ...makePrepared(),

      source: 'CART',
    };

    await expect(
      service.revalidate(
        tx,
        userId,
        prepared,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(evaluate).not.toHaveBeenCalled();
  });

  it('RV-16 rejects an expired context before evaluation', async () => {
    const prepared = {
      ...makePrepared(),

      expiresAt: new Date(
        Date.now() - 1,
      ),
    };

    await expect(
      service.revalidate(
        tx,
        userId,
        prepared,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(evaluate).not.toHaveBeenCalled();
  });

  it('RV-17 rejects a context expiring during promotion evaluation', async () => {
    const prepared = makePrepared();

    evaluate.mockImplementation(() => {
      prepared.expiresAt.setTime(
        Date.now() - 1,
      );

      return Promise.resolve(
        makeNone(),
      );
    });

    await expect(
      service.revalidate(
        tx,
        userId,
        prepared,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('RV-18 accepts a capped voucher discount', async () => {
    const current = {
      ...makeVoucher(),

      discountAmount: 50_000,
    };

    evaluate.mockResolvedValue(current);

    const result = await service.revalidate(
      tx,
      userId,
      makePrepared(),
      makeSnapshot(current),
    );

    expect(result.totals.totalAmount)
      .toBe(680_000);

    expect(result.promotion.discountAmount)
      .toBe(50_000);
  });

  it('RV-19 keeps product discounts separate from promotion discounts', async () => {
    const item = {
      ...makeItem(),

      discountPercent: 10,
      unitPrice: 315_000,
      lineTotal: 630_000,
    };

    const promotion = {
      ...makeVoucher(),

      discountAmount: 63_000,
    };

    const prepared = {
      ...makePrepared(),

      items: [item],

      merchandiseSubtotal: 630_000,
      discountAmount: 70_000,
      totalAmount: 660_000,
    };

    const snapshot = validateOrderSnapshot({
      source: 'BUY_NOW',

      itemsSnapshot: [item],

      promotionSnapshot: {
        ...makeSnapshot(promotion).promotion,

        merchandiseSubtotal: 630_000,
        productDiscountAmount: 70_000,
      },

      subtotal: 700_000,
      discountAmount: 133_000,
      shippingFee: 30_000,
      totalAmount: 597_000,
    });

    evaluate.mockResolvedValue(promotion);

    const result = await service.revalidate(
      tx,
      userId,
      prepared,
      snapshot,
    );

    expect(result.totals).toEqual({
      subtotal: 700_000,
      merchandiseSubtotal: 630_000,
      discountAmount: 133_000,
      shippingFee: 30_000,
      totalAmount: 597_000,
    });

    expect(evaluate).toHaveBeenCalledWith(
      {
        promotionType: PromotionType.VOUCHER,
        voucherCode: 'FORHER10',
      },

      630_000,

      tx,

      {
        userId,
        lines: prepared.items,
      },
    );
  });

  it('RV-20 rejects invalid recalculated prices', async () => {
    const prepared = {
      ...makePrepared(),

      items: [
        {
          ...makeItem(),

          unitPrice: -1,
        },
      ],
    };

    await expect(
      service.revalidate(
        tx,
        userId,
        prepared,
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('RV-21 does not mutate the supplied snapshot', async () => {
    const snapshot = makeSnapshot(
      makeVoucher(),
    );

    const before = JSON.stringify(snapshot);

    evaluate.mockResolvedValue(
      makeVoucher(),
    );

    await service.revalidate(
      tx,
      userId,
      makePrepared(),
      snapshot,
    );

    expect(JSON.stringify(snapshot))
      .toBe(before);
  });

  it('RV-22 does not grant an automatic promotion for NONE', async () => {
    evaluate.mockResolvedValue(
      makeVoucher(),
    );

    await expect(
      service.revalidate(
        tx,
        userId,
        makePrepared(),
        makeSnapshot(),
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(evaluate).toHaveBeenCalledTimes(1);
  });
});
