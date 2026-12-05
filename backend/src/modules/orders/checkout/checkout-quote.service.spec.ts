import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrderShippingAddressService } from '../shipping/order-shipping-address.service';

import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  ProductStatus,
  SyncState,
} from '@prisma/client';

import type { Prisma } from '@prisma/client';

import {
  VoucherDiscountService,
} from '../../vouchers/voucher-discount.service';

import {
  MembershipBenefitsService,
} from '../../membership/membership-benefits.service';

import {
  CheckoutPromotionService,
} from './checkout-promotion.service';

import {
  calculateQuoteTotals,
  CheckoutQuoteService,
} from './checkout-quote.service';

function makeVariant(
  quantity = 5,
  syncStatus: SyncState = SyncState.CONFIRMED,
) {
  return {
    id: 2,

    sku: 'M06TEST01',

    price: 350_000,

    isActive: true,

    colorDisplayLabel: null,

    sizeDisplayLabel: null,

    color: {
      id: 1,
      name: 'Red',
      hex: '#FF0000',
    },

    size: {
      code: 'M',
      name: 'M',
    },

    inventory: {
      quantity,
      syncStatus,
    },

    product: {
      id: 1,
      name: 'M06 Test Product',
      slug: 'm06-test-product',
      status: ProductStatus.ACTIVE,
      price: 350_000,
      discountPercent: 0,
      images: [],
    },
  };
}

function makeContext() {
  return {
    id: 9,

    userId: 7,

    source: 'BUY_NOW',

    expiresAt: new Date(
      Date.now() + 60_000,
    ),

    items: [
      {
        id: '2',
        variantId: '2',
        quantity: 2,
        unitPrice: 1,
      },
    ],
  };
}

function fixture() {
  const context = makeContext();

  const tx = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        id: 7,
        email: 'customer@example.test',
        emailVerifiedAt: new Date(),
        role: 'CUSTOMER',
        status: 'ACTIVE',
      }),
    },

    checkoutContext: {
      findFirst: jest.fn().mockResolvedValue(
        context,
      ),
    },

    productVariant: {
      findMany: jest.fn().mockResolvedValue([
        makeVariant(),
      ]),
    },
  };

  const evaluateVoucher =
    jest.fn().mockRejectedValue(
      new UnprocessableEntityException(
        'Mã ưu đãi không hợp lệ.',
      ),
    );

  const vouchers = {
    evaluate: evaluateVoucher,
  } as unknown as VoucherDiscountService;

  const evaluateMember =
    jest.fn().mockResolvedValue({
      eligible: false,
      reason: 'VERIFICATION_REQUIRED',
    });

  const membership = {
    evaluate: evaluateMember,
  } as unknown as MembershipBenefitsService;

  return {
    service: new CheckoutQuoteService(
      new CheckoutPromotionService(
        vouchers,
        membership,
      ),
      new OrderShippingAddressService(),
    ),

    evaluateVoucher,

    evaluateMember,

    context,

    tx,

    client:
      tx as unknown as Prisma.TransactionClient,
  };
}

describe('M06 calculateQuoteTotals', () => {
  it('01 calculates subtotal and shipping fee', () => {
    expect(
      calculateQuoteTotals([
        {
          originalUnitPrice: 350_000,
          unitPrice: 350_000,
          quantity: 2,
        },
      ]),
    ).toEqual({
      subtotal: 700_000,
      merchandiseSubtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    });
  });

  it('02 calculates product discount correctly', () => {
    expect(
      calculateQuoteTotals([
        {
          originalUnitPrice: 350_000,
          unitPrice: 315_000,
          quantity: 2,
        },
      ]),
    ).toEqual({
      subtotal: 700_000,
      merchandiseSubtotal: 630_000,
      discountAmount: 70_000,
      shippingFee: 30_000,
      totalAmount: 660_000,
    });
  });

  it('03 rejects empty items', () => {
    expect(
      () => calculateQuoteTotals([]),
    ).toThrow(
      UnprocessableEntityException,
    );
  });

  it('04 rejects invalid price or quantity', () => {
    expect(() =>
      calculateQuoteTotals([
        {
          originalUnitPrice: 100,
          unitPrice: 101,
          quantity: 1,
        },
      ]),
    ).toThrow(
      UnprocessableEntityException,
    );

    expect(() =>
      calculateQuoteTotals([
        {
          originalUnitPrice: 100,
          unitPrice: 100,
          quantity: 0,
        },
      ]),
    ).toThrow(
      UnprocessableEntityException,
    );
  });

  it('05 rejects excessive promotion discount', () => {
    expect(() =>
      calculateQuoteTotals(
        [
          {
            originalUnitPrice: 100,
            unitPrice: 100,
            quantity: 1,
          },
        ],
        101,
      ),
    ).toThrow(
      UnprocessableEntityException,
    );
  });
});

describe('M06 CheckoutQuoteService', () => {
  it('06 reads current server price', async () => {
    const {
      service,
      client,
      tx,
    } = fixture();

    await expect(
      service.prepare(
        client,
        7,
        '9',
      ),
    ).resolves.toMatchObject({
      contextId: 9,

      subtotal: 700_000,

      totalAmount: 730_000,

      items: [
        expect.objectContaining({
          variantId: '2',
          quantity: 2,
          unitPrice: 350_000,
        }),
      ],
    });

    expect(
      tx.checkoutContext.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        id: 9,
        userId: 7,
      },
    });
  });

  it('07 hides context belonging to another customer', async () => {
    const {
      service,
      client,
      tx,
    } = fixture();

    tx.checkoutContext.findFirst
      .mockResolvedValue(null);

    await expect(
      service.prepare(
        client,
        8,
        '9',
      ),
    ).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(
      tx.checkoutContext.findFirst,
    ).toHaveBeenCalledWith({
      where: {
        id: 9,
        userId: 8,
      },
    });

    expect(
      tx.productVariant.findMany,
    ).not.toHaveBeenCalled();
  });

  it('08 rejects expired checkout context', async () => {
    const {
      service,
      client,
      tx,
      context,
    } = fixture();

    tx.checkoutContext.findFirst
      .mockResolvedValue({
        ...context,

        expiresAt: new Date(
          Date.now() - 1000,
        ),
      });

    await expect(
      service.prepare(
        client,
        7,
        '9',
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(
      tx.productVariant.findMany,
    ).not.toHaveBeenCalled();
  });

  it('09 rejects missing SKU', async () => {
    const {
      service,
      client,
      tx,
    } = fixture();

    tx.productVariant.findMany
      .mockResolvedValue([]);

    await expect(
      service.prepare(
        client,
        7,
        '9',
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('10 rejects insufficient stock', async () => {
    const {
      service,
      client,
      tx,
    } = fixture();

    tx.productVariant.findMany
      .mockResolvedValue([
        makeVariant(1),
      ]);

    await expect(
      service.prepare(
        client,
        7,
        '9',
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('11 rejects unconfirmed inventory', async () => {
    const {
      service,
      client,
      tx,
    } = fixture();

    tx.productVariant.findMany
      .mockResolvedValue([
        makeVariant(
          5,
          SyncState.PENDING,
        ),
      ]);

    await expect(
      service.prepare(
        client,
        7,
        '9',
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('12 rejects duplicated variant in context', async () => {
    const {
      service,
      client,
      tx,
      context,
    } = fixture();

    tx.checkoutContext.findFirst
      .mockResolvedValue({
        ...context,

        items: [
          context.items[0],
          context.items[0],
        ],
      });

    await expect(
      service.prepare(
        client,
        7,
        '9',
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(
      tx.productVariant.findMany,
    ).not.toHaveBeenCalled();
  });
});

const quoteRequest = {
  checkoutContextId: '9',

  address: {
    recipientName: 'Customer M06 Test',
    phone: '0901234567',
    addressLine: 'Ho Chi Minh City',
    province: 'TP.HCM',
  },

  paymentMethod: 'COD',

  promotionType: 'NONE',
} as const;

function persistenceFixture() {
  const base = fixture();

  const create = jest.fn().mockResolvedValue({
    id: 11,
  });

  Object.assign(base.tx, {
    checkoutQuote: {
      create,
    },
  });

  return {
    ...base,
    create,
  };
}

describe('M06 CheckoutQuote persistence', () => {
  it('13 saves quote and snapshots', async () => {
    const {
      service,
      client,
      context,
      create,
      evaluateMember,
      evaluateVoucher,
    } = persistenceFixture();

    const result = await service.create(
      client,
      7,
      quoteRequest,
    );

    expect(result).toMatchObject({
      id: '11',
      checkoutContextId: '9',
      subtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
      currency: 'VND',
      promotionType: 'NONE',
      promotionPercent: 0,
      requiresVerification: false,
    });

    expect(create)
      .toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith({
      data: {
        contextId: 9,

        subtotal: 700_000,

        discountAmount: 0,

        shippingFee: 30_000,

        totalAmount: 730_000,

        promotionSnapshot: {
          snapshotVersion: 1,

          source: 'BUY_NOW',

          promotionType: 'NONE',

          promotionPercent: 0,

          promotionDiscount: 0,

          productDiscountAmount: 0,

          merchandiseSubtotal: 700_000,

          requiresVerification: false,

          voucherCode: null,

          paymentMethod: 'COD',

          address: {
            ...quoteRequest.address,
            email: 'customer@example.test',
            ward: null,
            district: null,
            postalCode: null,
          },
        },

        itemsSnapshot: result.items,

        expiresAt: context.expiresAt,
      },

      select: {
        id: true,
      },
    });

    expect(evaluateMember)
      .not.toHaveBeenCalled();

    expect(evaluateVoucher)
      .not.toHaveBeenCalled();
  });

  it('14 rejects invalid voucher promotion', async () => {
    const {
      service,
      client,
      create,
    } = persistenceFixture();

    await expect(
      service.create(
        client,
        7,
        {
          ...quoteRequest,

          promotionType: 'VOUCHER',

          voucherCode: 'FORHER10',
        },
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(create)
      .not.toHaveBeenCalled();
  });

  it('15 rejects unverified member promotion', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
    } = persistenceFixture();

    await expect(
      service.create(
        client,
        7,
        {
          ...quoteRequest,

          promotionType: 'MEMBER',
        },
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(evaluateMember)
      .toHaveBeenCalledTimes(1);

    expect(create)
      .not.toHaveBeenCalled();
  });

  it('16 rejects birthday when member or date of birth is unverified', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
    } = persistenceFixture();

    evaluateMember.mockResolvedValue({
      eligible: false,
      requiresVerification: true,
      reason: 'VERIFICATION_REQUIRED',
      profileId: 2,
      birthdayYear: null,
    });

    await expect(
      service.create(
        client,
        7,
        {
          ...quoteRequest,
          promotionType: 'BIRTHDAY',
        },
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(evaluateMember)
      .toHaveBeenCalledTimes(1);

    expect(create)
      .not.toHaveBeenCalled();
  });

  it('17 rejects voucher code with NONE promotion', async () => {
    const {
      service,
      client,
      create,
    } = persistenceFixture();

    await expect(
      service.create(
        client,
        7,
        {
          ...quoteRequest,

          voucherCode: 'FORHER10',
        },
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(create)
      .not.toHaveBeenCalled();
  });

  it('18 does not save quote for missing context', async () => {
    const {
      service,
      client,
      tx,
      create,
    } = persistenceFixture();

    tx.checkoutContext.findFirst
      .mockResolvedValue(null);

    await expect(
      service.create(
        client,
        7,
        quoteRequest,
      ),
    ).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(create)
      .not.toHaveBeenCalled();
  });

  it('19 does not save quote with insufficient stock', async () => {
    const {
      service,
      client,
      tx,
      create,
    } = persistenceFixture();

    tx.productVariant.findMany
      .mockResolvedValue([
        makeVariant(1),
      ]);

    await expect(
      service.create(
        client,
        7,
        quoteRequest,
      ),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(create)
      .not.toHaveBeenCalled();
  });

  it('20 saves voucher discount and version snapshot', async () => {
    const {
      service,
      client,
      create,
      evaluateVoucher,
      evaluateMember,
    } = persistenceFixture();

    evaluateVoucher.mockResolvedValue({
      voucherId: 1,

      voucherCode: 'FORHER10',

      voucherVersion: 3,

      promotionType: 'VOUCHER',

      promotionPercent: 10,

      discountAmount: 70_000,
    });

    const result = await service.create(
      client,
      7,
      {
        ...quoteRequest,

        promotionType: 'VOUCHER',

        voucherCode: 'FORHER10',
      },
    );

    expect(evaluateVoucher)
      .toHaveBeenCalledTimes(1);

    expect(evaluateVoucher)
      .toHaveBeenCalledWith(
        {
          code: 'FORHER10',

          merchandiseSubtotal: 700_000,

          promotionType: 'VOUCHER',
        },

        client,
      );

    expect(result).toMatchObject({
      subtotal: 700_000,
      discountAmount: 70_000,
      shippingFee: 30_000,
      totalAmount: 660_000,
      promotionType: 'VOUCHER',
      promotionPercent: 10,
      requiresVerification: false,
    });

    expect(create)
      .toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal: 700_000,

          discountAmount: 70_000,

          shippingFee: 30_000,

          totalAmount: 660_000,

          promotionSnapshot: expect.objectContaining({
            promotionType: 'VOUCHER',

            promotionPercent: 10,

            promotionDiscount: 70_000,

            merchandiseSubtotal: 700_000,

            voucherId: 1,

            voucherCode: 'FORHER10',

            voucherVersion: 3,

            requiresVerification: false,
          }),
        }),
      }),
    );

    expect(evaluateMember)
      .not.toHaveBeenCalled();
  });
});

describe('M06 MEMBER quote persistence', () => {
  it('21 saves membership discount and policy snapshot', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
      evaluateVoucher,
    } = persistenceFixture();

    evaluateMember.mockResolvedValue({
      eligible: true,

      requiresVerification: false,

      reason: null,

      tier: 'VIP',

      policyVersion: 3,

      profileId: 2,

      discountPercent: 10,

      discountAmount: 70_000,
    });

    const result = await service.create(
      client,
      7,
      {
        ...quoteRequest,

        promotionType: 'MEMBER',
      },
    );

    expect(evaluateMember)
      .toHaveBeenCalledTimes(1);

    expect(evaluateMember)
      .toHaveBeenCalledWith(
        {
          userId: 7,

          promotionType: 'MEMBER',

          lines: result.items,

          hasVoucher: false,
        },

        client,
      );

    expect(evaluateVoucher)
      .not.toHaveBeenCalled();

    expect(result).toMatchObject({
      id: '11',

      checkoutContextId: '9',

      subtotal: 700_000,

      discountAmount: 70_000,

      shippingFee: 30_000,

      totalAmount: 660_000,

      membershipTier: 'VIP',

      promotionType: 'MEMBER',

      promotionPercent: 10,

      requiresVerification: false,
    });

    expect(create)
      .toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal: 700_000,

          discountAmount: 70_000,

          shippingFee: 30_000,

          totalAmount: 660_000,

          promotionSnapshot: expect.objectContaining({
            membershipTier: 'VIP',

            membershipPolicyVersion: 3,

            memberProfileId: 2,

            promotionType: 'MEMBER',

            promotionPercent: 10,

            promotionDiscount: 70_000,

            voucherCode: null,

            requiresVerification: false,
          }),
        }),
      }),
    );
  });
});

describe('M06 BIRTHDAY quote persistence', () => {
  const birthdayRequest = {
    ...quoteRequest,
    promotionType: 'BIRTHDAY',
  } as const;

  const pendingBirthday = {
    promotionType: 'BIRTHDAY',
    eligible: false,
    requiresVerification: true,
    reason: 'VERIFICATION_REQUIRED',
    profileId: 2,
    birthdayYear: 2026,
    tier: 'SUPER_VIP',
    policyVersion: 1,
    discountPercent: 0,
    discountAmount: 0,
  } as const;

  it('22 saves pending birthday quote with zero promotion discount', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
      evaluateVoucher,
    } = persistenceFixture();

    evaluateMember.mockResolvedValue(
      pendingBirthday,
    );

    const result = await service.create(
      client,
      7,
      birthdayRequest,
    );

    expect(result).toMatchObject({
      id: '11',
      checkoutContextId: '9',
      subtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
      membershipTier: 'SUPER_VIP',
      promotionType: 'BIRTHDAY',
      promotionPercent: 0,
      requiresVerification: true,
    });

    expect(evaluateMember)
      .toHaveBeenCalledWith(
        {
          userId: 7,
          promotionType: 'BIRTHDAY',
          lines: result.items,
          hasVoucher: false,
        },
        client,
      );

    expect(evaluateVoucher)
      .not.toHaveBeenCalled();

    expect(create)
      .toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal: 700_000,
          discountAmount: 0,
          shippingFee: 30_000,
          totalAmount: 730_000,

          promotionSnapshot: expect.objectContaining({
            promotionType: 'BIRTHDAY',
            promotionPercent: 0,
            promotionDiscount: 0,
            membershipTier: 'SUPER_VIP',
            membershipPolicyVersion: 1,
            memberProfileId: 2,
            birthdayYear: 2026,
            requiresVerification: true,
            voucherCode: null,
          }),
        }),
      }),
    );
  });

  it('23 preserves verified birthday discount and snapshot', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
      evaluateVoucher,
    } = persistenceFixture();

    // Simulated eligible M09 result.
    // This does not verify a real KiotViet customer.
    evaluateMember.mockResolvedValue({
      ...pendingBirthday,

      eligible: true,

      requiresVerification: false,

      reason: null,

      discountPercent: 20,

      discountAmount: 140_000,
    });

    const result = await service.create(
      client,
      7,
      birthdayRequest,
    );

    expect(result).toMatchObject({
      subtotal: 700_000,
      discountAmount: 140_000,
      shippingFee: 30_000,
      totalAmount: 590_000,
      membershipTier: 'SUPER_VIP',
      promotionType: 'BIRTHDAY',
      promotionPercent: 20,
      requiresVerification: false,
    });

    expect(create)
      .toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          discountAmount: 140_000,
          totalAmount: 590_000,

          promotionSnapshot: expect.objectContaining({
            promotionType: 'BIRTHDAY',
            promotionPercent: 20,
            promotionDiscount: 140_000,
            membershipTier: 'SUPER_VIP',
            membershipPolicyVersion: 1,
            memberProfileId: 2,
            birthdayYear: 2026,
            requiresVerification: false,
            voucherCode: null,
          }),
        }),
      }),
    );

    expect(evaluateVoucher)
      .not.toHaveBeenCalled();
  });

  it.each([
    'OUTSIDE_BIRTHDAY_WINDOW',
    'BIRTHDAY_ALREADY_CLAIMED',
    'NO_FULL_PRICE_ITEMS',
  ] as const)(
    '24 rejects unavailable birthday without saving quote: %s',
    async (reason) => {
      const {
        service,
        client,
        create,
        evaluateMember,
      } = persistenceFixture();

      evaluateMember.mockResolvedValue({
        ...pendingBirthday,
        reason,
        requiresVerification: false,
      });

      await expect(
        service.create(
          client,
          7,
          birthdayRequest,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(create)
        .not.toHaveBeenCalled();
    },
  );

  it('25 rejects birthday combined with voucher before evaluation', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
      evaluateVoucher,
    } = persistenceFixture();

    await expect(
      service.create(
        client,
        7,
        {
          ...birthdayRequest,
          voucherCode: 'FORHER10',
        },
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(evaluateMember)
      .not.toHaveBeenCalled();

    expect(evaluateVoucher)
      .not.toHaveBeenCalled();

    expect(create)
      .not.toHaveBeenCalled();
  });
});

describe('M06 Promotion Snapshot Integrity', () => {
  const baseSnapshot = {
    snapshotVersion: 1,
    source: 'BUY_NOW',
    productDiscountAmount: 0,
    merchandiseSubtotal: 700_000,
    paymentMethod: 'COD',
    address: {
            ...quoteRequest.address,
            email: 'customer@example.test',
            ward: null,
            district: null,
            postalCode: null,
          },
  };

  it('SNAP-01 persists an isolated NONE snapshot', async () => {
    const {
      service,
      client,
      create,
      evaluateVoucher,
      evaluateMember,
    } = persistenceFixture();

    const result = await service.create(
      client,
      7,
      quoteRequest,
    );

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal: 700_000,
          discountAmount: 0,
          shippingFee: 30_000,
          totalAmount: 730_000,
          itemsSnapshot: result.items,

          promotionSnapshot: {
            ...baseSnapshot,

            promotionType: 'NONE',
            promotionPercent: 0,
            promotionDiscount: 0,
            requiresVerification: false,
            voucherCode: null,
          },
        }),
      }),
    );

    expect(evaluateVoucher).not.toHaveBeenCalled();
    expect(evaluateMember).not.toHaveBeenCalled();
  });

  it('SNAP-02 persists only voucher-specific snapshot fields', async () => {
    const {
      service,
      client,
      create,
      evaluateVoucher,
      evaluateMember,
    } = persistenceFixture();

    evaluateVoucher.mockResolvedValue({
      promotionType: 'VOUCHER',
      promotionPercent: 10,
      discountAmount: 70_000,
      voucherCode: 'FORHER10',
      voucherId: 1,
      voucherVersion: 3,
    });

    await service.create(
      client,
      7,
      {
        ...quoteRequest,
        promotionType: 'VOUCHER',
        voucherCode: 'FORHER10',
      },
    );

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalAmount: 660_000,

          promotionSnapshot: {
            ...baseSnapshot,

            promotionType: 'VOUCHER',
            promotionPercent: 10,
            promotionDiscount: 70_000,
            requiresVerification: false,
            voucherCode: 'FORHER10',
            voucherId: 1,
            voucherVersion: 3,
          },
        }),
      }),
    );

    expect(evaluateMember).not.toHaveBeenCalled();
  });

  it('SNAP-03 persists only member-specific snapshot fields', async () => {
    const {
      service,
      client,
      create,
      evaluateVoucher,
      evaluateMember,
    } = persistenceFixture();

    evaluateMember.mockResolvedValue({
      eligible: true,
      requiresVerification: false,
      reason: null,
      tier: 'SUPER_VIP',
      policyVersion: 2,
      profileId: 1,
      discountPercent: 15,
      discountAmount: 105_000,
    });

    await service.create(
      client,
      7,
      {
        ...quoteRequest,
        promotionType: 'MEMBER',
      },
    );

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalAmount: 625_000,

          promotionSnapshot: {
            ...baseSnapshot,

            promotionType: 'MEMBER',
            promotionPercent: 15,
            promotionDiscount: 105_000,
            requiresVerification: false,
            voucherCode: null,
            membershipTier: 'SUPER_VIP',
            membershipPolicyVersion: 2,
            memberProfileId: 1,
          },
        }),
      }),
    );

    expect(evaluateVoucher).not.toHaveBeenCalled();
  });

  it('SNAP-04 persists pending birthday without a granted discount', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
    } = persistenceFixture();

    evaluateMember.mockResolvedValue({
      promotionType: 'BIRTHDAY',
      eligible: false,
      requiresVerification: true,
      reason: 'VERIFICATION_REQUIRED',
      tier: 'SUPER_VIP',
      policyVersion: 1,
      profileId: 1,
      birthdayYear: 2026,
      discountPercent: 0,
      discountAmount: 0,
    });

    await service.create(
      client,
      7,
      {
        ...quoteRequest,
        promotionType: 'BIRTHDAY',
      },
    );

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          discountAmount: 0,
          totalAmount: 730_000,

          promotionSnapshot: {
            ...baseSnapshot,

            promotionType: 'BIRTHDAY',
            promotionPercent: 0,
            promotionDiscount: 0,
            requiresVerification: true,
            voucherCode: null,
            membershipTier: 'SUPER_VIP',
            membershipPolicyVersion: 1,
            memberProfileId: 1,
            birthdayYear: 2026,
          },
        }),
      }),
    );
  });

  it('SNAP-05 persists the simulated verified birthday snapshot', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
      evaluateVoucher,
    } = persistenceFixture();

    // Mocked eligible result only.
    // Not a real KiotViet verification.
    evaluateMember.mockResolvedValue({
      promotionType: 'BIRTHDAY',
      eligible: true,
      requiresVerification: false,
      reason: null,
      tier: 'SUPER_VIP',
      policyVersion: 1,
      profileId: 1,
      birthdayYear: 2026,
      discountPercent: 20,
      discountAmount: 140_000,
    });

    await service.create(
      client,
      7,
      {
        ...quoteRequest,
        promotionType: 'BIRTHDAY',
      },
    );

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          discountAmount: 140_000,
          totalAmount: 590_000,

          promotionSnapshot: {
            ...baseSnapshot,

            promotionType: 'BIRTHDAY',
            promotionPercent: 20,
            promotionDiscount: 140_000,
            requiresVerification: false,
            voucherCode: null,
            membershipTier: 'SUPER_VIP',
            membershipPolicyVersion: 1,
            memberProfileId: 1,
            birthdayYear: 2026,
          },
        }),
      }),
    );

    expect(evaluateVoucher).not.toHaveBeenCalled();
  });

  it('SNAP-06 preserves earlier snapshot data after membership changes', async () => {
    const {
      service,
      client,
      create,
      evaluateMember,
    } = persistenceFixture();

    evaluateMember
      .mockResolvedValueOnce({
        eligible: true,
        requiresVerification: false,
        reason: null,
        tier: 'LOYAL',
        policyVersion: 1,
        profileId: 1,
        discountPercent: 5,
        discountAmount: 35_000,
      })
      .mockResolvedValueOnce({
        eligible: true,
        requiresVerification: false,
        reason: null,
        tier: 'SUPER_VIP',
        policyVersion: 2,
        profileId: 1,
        discountPercent: 15,
        discountAmount: 105_000,
      });

    const request = {
      ...quoteRequest,
      promotionType: 'MEMBER',
    } as const;

    const first = await service.create(
      client,
      7,
      request,
    );

    const second = await service.create(
      client,
      7,
      request,
    );

    expect(create).toHaveBeenCalledTimes(2);

    expect(first.totalAmount).toBe(695_000);
    expect(second.totalAmount).toBe(625_000);

    expect(create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          totalAmount: 695_000,

          promotionSnapshot: expect.objectContaining({
            membershipTier: 'LOYAL',
            membershipPolicyVersion: 1,
            promotionPercent: 5,
            promotionDiscount: 35_000,
          }),
        }),
      }),
    );

    expect(create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          totalAmount: 625_000,

          promotionSnapshot: expect.objectContaining({
            membershipTier: 'SUPER_VIP',
            membershipPolicyVersion: 2,
            promotionPercent: 15,
            promotionDiscount: 105_000,
          }),
        }),
      }),
    );
  });

  it('SNAP-07 separates product discounts from promotion discounts', () => {
    const result = calculateQuoteTotals(
      [
        {
          originalUnitPrice: 350_000,
          unitPrice: 315_000,
          quantity: 2,
        },
        {
          originalUnitPrice: 350_000,
          unitPrice: 350_000,
          quantity: 1,
        },
      ],
      52_500,
    );

    expect(result).toEqual({
      subtotal: 1_050_000,
      merchandiseSubtotal: 980_000,
      discountAmount: 122_500,
      shippingFee: 30_000,
      totalAmount: 957_500,
    });

    expect(
      result.subtotal - result.merchandiseSubtotal,
    ).toBe(70_000);

    expect(
      result.discountAmount - 70_000,
    ).toBe(52_500);
  });

  it('SNAP-08 rejects a promotion discount greater than merchandise subtotal', () => {
    expect(() =>
      calculateQuoteTotals(
        [
          {
            originalUnitPrice: 350_000,
            unitPrice: 350_000,
            quantity: 2,
          },
        ],
        700_001,
      ),
    ).toThrow(UnprocessableEntityException);
  });
});

describe('M06 Checkout Shipping Snapshot Integration', () => {
  it('QS-01 persists account email and structured address', async () => {
    const { service, client, create, tx } =
      persistenceFixture();

    await service.create(client, 7, {
      ...quoteRequest,
      address: {
        ...quoteRequest.address,
        ward: 'Ben Thanh',
        district: 'District 1',
        postalCode: '700000',
      },
    });

    expect(tx.user.findUnique).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          promotionSnapshot: expect.objectContaining({
            address: {
              ...quoteRequest.address,
              email: 'customer@example.test',
              ward: 'Ben Thanh',
              district: 'District 1',
              postalCode: '700000',
            },
          }),
        }),
      }),
    );
  });

  it('QS-02 does not persist a quote with missing province', async () => {
    const { service, client, create } =
      persistenceFixture();

    await expect(
      service.create(client, 7, {
        ...quoteRequest,
        address: {
          ...quoteRequest.address,
          province: undefined as unknown as string,
        },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(create).not.toHaveBeenCalled();
  });

  it('QS-03 does not persist a quote for an unverified account', async () => {
    const { service, client, create, tx } =
      persistenceFixture();

    tx.user.findUnique.mockResolvedValue({
      id: 7,
      email: 'customer@example.test',
      emailVerifiedAt: null,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    });

    await expect(
      service.create(client, 7, quoteRequest),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(create).not.toHaveBeenCalled();
  });

  it('QS-04 does not persist a quote with a locked account', async () => {
    const { service, client, create, tx } =
      persistenceFixture();

    tx.user.findUnique.mockResolvedValue({
      id: 7,
      email: 'customer@example.test',
      emailVerifiedAt: new Date(),
      role: 'CUSTOMER',
      status: 'LOCKED',
    });

    await expect(
      service.create(client, 7, quoteRequest),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(create).not.toHaveBeenCalled();
  });

  it('QS-05 preserves the original pricing results', async () => {
    const { service, client } =
      persistenceFixture();

    const result = await service.create(
      client,
      7,
      quoteRequest,
    );

    expect(result).toMatchObject({
      subtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
      promotionType: 'NONE',
    });
  });

  it('QS-06 preserves shipping information captured at quote time', async () => {
    const { service, client, create, tx } =
      persistenceFixture();

    await service.create(client, 7, quoteRequest);

    tx.user.findUnique.mockResolvedValue({
      id: 7,
      email: 'changed@example.test',
      emailVerifiedAt: new Date(),
      role: 'CUSTOMER',
      status: 'ACTIVE',
    });

    await service.create(client, 7, quoteRequest);

    expect(create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          promotionSnapshot: expect.objectContaining({
            address: expect.objectContaining({
              email: 'customer@example.test',
            }),
          }),
        }),
      }),
    );

    expect(create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          promotionSnapshot: expect.objectContaining({
            address: expect.objectContaining({
              email: 'changed@example.test',
            }),
          }),
        }),
      }),
    );
  });

  it('QS-07 preserves account query errors without persisting a quote', async () => {
    const { service, client, create, tx } =
      persistenceFixture();

    const error = new Error('Account query failed');

    tx.user.findUnique.mockRejectedValue(error);

    await expect(
      service.create(client, 7, quoteRequest),
    ).rejects.toBe(error);

    expect(create).not.toHaveBeenCalled();
  });
});
