import {
  UnprocessableEntityException,
} from '@nestjs/common';

import { PromotionType } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import {
  VoucherDiscountService,
} from '../../vouchers/voucher-discount.service';

import {
  MembershipBenefitsService,
} from '../../membership/membership-benefits.service';

import type {
  MembershipDiscountResult,
} from '../../membership/membership-benefits.service';

import {
  CheckoutPromotionService,
} from './checkout-promotion.service';

describe('M06 CheckoutPromotionService', () => {
  let service: CheckoutPromotionService;

  const tx = {} as Prisma.TransactionClient;

  const evaluateVoucher = jest.fn();

  const evaluateMember = jest.fn();

  const reserveBirthday = jest.fn();

  const vouchers = {
    evaluate: evaluateVoucher,
  } as unknown as VoucherDiscountService;

  const membership = {
    evaluate: evaluateMember,

    reserveBirthday,
  } as unknown as MembershipBenefitsService;

  const context = {
    userId: 7,

    lines: [
      {
        quantity: 2,

        originalUnitPrice: 350_000,

        unitPrice: 350_000,

        discountPercent: 0,
      },
    ],
  };

  function birthdayResult(
    overrides: Partial<MembershipDiscountResult> = {},
  ): MembershipDiscountResult {
    return {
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

      ...overrides,
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    service = new CheckoutPromotionService(
      vouchers,
      membership,
    );
  });

  afterEach(() => {
    expect(reserveBirthday)
      .not.toHaveBeenCalled();
  });

  describe('NONE promotion', () => {
    it.each([
      undefined,
      null,
      '',
      '   ',
    ])(
      'accepts NONE with empty voucher code: %p',

      async (voucherCode) => {
        const result = await service.evaluate(
          {
            promotionType: PromotionType.NONE,

            voucherCode,
          },

          700_000,

          tx,

          context,
        );

        expect(result).toEqual({
          promotionType: PromotionType.NONE,

          promotionPercent: 0,

          discountAmount: 0,

          requiresVerification: false,

          voucherCode: null,
        });

        expect(evaluateVoucher)
          .not.toHaveBeenCalled();

        expect(evaluateMember)
          .not.toHaveBeenCalled();
      },
    );

    it('rejects NONE with a voucher code', async () => {
      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.NONE,

            voucherCode: 'FORHER10',
          },

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(evaluateVoucher)
        .not.toHaveBeenCalled();

      expect(evaluateMember)
        .not.toHaveBeenCalled();
    });
  });

  describe('VOUCHER promotion', () => {
    it('evaluates voucher using server subtotal and transaction', async () => {
      evaluateVoucher.mockResolvedValue({
        voucherId: 1,

        voucherCode: 'FORHER10',

        voucherVersion: 3,

        promotionType: PromotionType.VOUCHER,

        promotionPercent: 10,

        discountAmount: 70_000,
      });

      const result = await service.evaluate(
        {
          promotionType: PromotionType.VOUCHER,

          voucherCode: ' forher10 ',
        },

        700_000,

        tx,

        context,
      );

      expect(evaluateVoucher)
        .toHaveBeenCalledTimes(1);

      expect(evaluateVoucher)
        .toHaveBeenCalledWith(
          {
            code: ' forher10 ',

            merchandiseSubtotal: 700_000,

            promotionType: PromotionType.VOUCHER,
          },

          tx,
        );

      expect(result).toEqual({
        promotionType: PromotionType.VOUCHER,

        promotionPercent: 10,

        discountAmount: 70_000,

        requiresVerification: false,

        voucherCode: 'FORHER10',

        voucherId: 1,

        voucherVersion: 3,
      });

      expect(evaluateMember)
        .not.toHaveBeenCalled();
    });

    it('preserves the capped discount from M05', async () => {
      evaluateVoucher.mockResolvedValue({
        voucherId: 1,

        voucherCode: 'FORHER10',

        voucherVersion: 3,

        promotionType: PromotionType.VOUCHER,

        promotionPercent: 10,

        discountAmount: 100_000,
      });

      const result = await service.evaluate(
        {
          promotionType: PromotionType.VOUCHER,

          voucherCode: 'FORHER10',
        },

        2_100_000,

        tx,

        context,
      );

      expect(result.discountAmount)
        .toBe(100_000);
    });

    it('propagates voucher business errors', async () => {
      const error =
        new UnprocessableEntityException(
          'Invalid voucher',
        );

      evaluateVoucher.mockRejectedValue(error);

      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.VOUCHER,

            voucherCode: 'INVALID',
          },

          700_000,

          tx,

          context,
        ),
      ).rejects.toBe(error);
    });
  });

  describe('MEMBER promotion', () => {
    it('delegates to M09 with authenticated user and server lines', async () => {
      evaluateMember.mockResolvedValue({
        eligible: true,

        requiresVerification: false,

        tier: 'VIP',

        policyVersion: 3,

        profileId: 2,

        discountPercent: 10,

        discountAmount: 70_000,
      });

      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.MEMBER,
          },

          700_000,

          tx,

          context,
        ),
      ).resolves.toEqual({
        promotionType: PromotionType.MEMBER,

        promotionPercent: 10,

        discountAmount: 70_000,

        requiresVerification: false,

        voucherCode: null,

        membershipTier: 'VIP',

        membershipPolicyVersion: 3,

        memberProfileId: 2,
      });

      expect(evaluateMember)
        .toHaveBeenCalledTimes(1);

      expect(evaluateMember)
        .toHaveBeenCalledWith(
          {
            ...context,

            promotionType: 'MEMBER',

            hasVoucher: false,
          },

          tx,
        );

      expect(evaluateVoucher)
        .not.toHaveBeenCalled();
    });

    it.each([
      'VERIFICATION_REQUIRED',
      'NOT_ELIGIBLE',
      'NO_FULL_PRICE_ITEMS',
    ])(
      'rejects unavailable MEMBER: %s',

      async (reason) => {
        evaluateMember.mockResolvedValue({
          eligible: false,

          reason,
        });

        await expect(
          service.evaluate(
            {
              promotionType: PromotionType.MEMBER,
            },

            700_000,

            tx,

            context,
          ),
        ).rejects.toBeInstanceOf(
          UnprocessableEntityException,
        );

        expect(evaluateVoucher)
          .not.toHaveBeenCalled();
      },
    );

    it('rejects stacking member and voucher', async () => {
      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.MEMBER,

            voucherCode: 'FORHER10',
          },

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(evaluateMember)
        .not.toHaveBeenCalled();

      expect(evaluateVoucher)
        .not.toHaveBeenCalled();
    });
  });

  describe('BIRTHDAY promotion', () => {
    const input = {
      promotionType: PromotionType.BIRTHDAY,
    } as const;

    it('BD-01 delegates to M09 without fabricated source verification', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult(),
      );

      await service.evaluate(
        input,

        700_000,

        tx,

        context,
      );

      expect(evaluateMember)
        .toHaveBeenCalledTimes(1);

      expect(evaluateMember)
        .toHaveBeenCalledWith(
          {
            userId: 7,

            promotionType: 'BIRTHDAY',

            lines: context.lines,

            hasVoucher: false,
          },

          tx,
        );

      expect(evaluateVoucher)
        .not.toHaveBeenCalled();
    });

    it('BD-02 rejects missing member profile', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult({
          profileId: null,

          birthdayYear: null,
        }),
      );

      await expect(
        service.evaluate(
          input,

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });

    it('BD-03 rejects unverified birthday', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult({
          birthdayYear: null,
        }),
      );

      await expect(
        service.evaluate(
          input,

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });

    it('BD-04 returns pending verification with zero discount', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult(),
      );

      await expect(
        service.evaluate(
          input,

          700_000,

          tx,

          context,
        ),
      ).resolves.toEqual({
        promotionType: PromotionType.BIRTHDAY,

        promotionPercent: 0,

        discountAmount: 0,

        requiresVerification: true,

        voucherCode: null,

        membershipTier: 'SUPER_VIP',

        membershipPolicyVersion: 1,

        memberProfileId: 2,

        birthdayYear: 2026,
      });
    });

    it('BD-05 never grants discount while verification is pending', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult({
          discountPercent: 20,

          discountAmount: 140_000,
        }),
      );

      const result = await service.evaluate(
        input,

        700_000,

        tx,

        context,
      );

      expect(result.promotionPercent)
        .toBe(0);

      expect(result.discountAmount)
        .toBe(0);

      expect(result.requiresVerification)
        .toBe(true);
    });

    it.each([
      'OUTSIDE_BIRTHDAY_WINDOW',
      'BIRTHDAY_ALREADY_CLAIMED',
      'NO_FULL_PRICE_ITEMS',
      'NOT_ELIGIBLE',
      'PROMOTION_NOT_STACKABLE',
    ] as const)(
      'BD-06 rejects unavailable BIRTHDAY: %s',

      async (reason) => {
        evaluateMember.mockResolvedValue(
          birthdayResult({
            reason,

            requiresVerification: false,
          }),
        );

        await expect(
          service.evaluate(
            input,

            700_000,

            tx,

            context,
          ),
        ).rejects.toBeInstanceOf(
          UnprocessableEntityException,
        );
      },
    );

    it.each([
      ['UNRANKED', 10, 70_000],
      ['LOYAL', 10, 70_000],
      ['VIP', 15, 105_000],
      ['SUPER_VIP', 20, 140_000],
    ] as const)(
      'BD-07 preserves eligible M09 result: %s',

      async (
        tier,
        discountPercent,
        discountAmount,
      ) => {
        // Mocked eligible result for unit testing.
        // This is not a real KiotViet verification.
        evaluateMember.mockResolvedValue(
          birthdayResult({
            eligible: true,

            requiresVerification: false,

            reason: null,

            tier,

            discountPercent,

            discountAmount,
          }),
        );

        await expect(
          service.evaluate(
            input,

            700_000,

            tx,

            context,
          ),
        ).resolves.toMatchObject({
          promotionType: PromotionType.BIRTHDAY,

          membershipTier: tier,

          promotionPercent: discountPercent,

          discountAmount,

          requiresVerification: false,

          birthdayYear: 2026,

          memberProfileId: 2,

          membershipPolicyVersion: 1,

          voucherCode: null,
        });
      },
    );

    it('BD-08 rejects stacking birthday and voucher', async () => {
      await expect(
        service.evaluate(
          {
            ...input,

            voucherCode: 'FORHER10',
          },

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(evaluateMember)
        .not.toHaveBeenCalled();

      expect(evaluateVoucher)
        .not.toHaveBeenCalled();
    });

    it('BD-09 rejects inconsistent eligible result', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult({
          eligible: true,

          requiresVerification: true,

          discountPercent: 20,

          discountAmount: 140_000,
        }),
      );

      await expect(
        service.evaluate(
          input,

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });

    it('BD-10 rejects eligible result without birthday year', async () => {
      evaluateMember.mockResolvedValue(
        birthdayResult({
          eligible: true,

          requiresVerification: false,

          reason: null,

          birthdayYear: null,
        }),
      );

      await expect(
        service.evaluate(
          input,

          700_000,

          tx,

          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });
  });
});