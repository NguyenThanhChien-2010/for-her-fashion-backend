import { UnprocessableEntityException } from '@nestjs/common';

import { PromotionType } from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { VoucherDiscountService } from '../../vouchers/voucher-discount.service';

import { MembershipBenefitsService } from '../../membership/membership-benefits.service';

import { CheckoutPromotionService } from './checkout-promotion.service';

describe('M06 Checkout Promotion Isolation', () => {
  let service: CheckoutPromotionService;

  const evaluateVoucher = jest.fn();
  const evaluateMembership = jest.fn();

  const tx = {} as Prisma.TransactionClient;

  const context = {
    userId: 1,
    lines: [
      {
        quantity: 2,
        originalUnitPrice: 350_000,
        unitPrice: 350_000,
        discountPercent: 0,
      },
    ],
  };

  const subtotal = 700_000;

  beforeEach(() => {
    jest.resetAllMocks();

    const vouchers = {
      evaluate: evaluateVoucher,
    } as unknown as VoucherDiscountService;

    const membership = {
      evaluate: evaluateMembership,
    } as unknown as MembershipBenefitsService;

    service = new CheckoutPromotionService(
      vouchers,
      membership,
    );
  });

  describe('invalid promotion combinations', () => {
    it.each([
      PromotionType.NONE,
      PromotionType.MEMBER,
      PromotionType.BIRTHDAY,
    ])(
      'rejects %s with a voucher before calling dependencies',
      async (promotionType) => {
        await expect(
          service.evaluate(
            {
              promotionType,
              voucherCode: 'FORHER10',
            },
            subtotal,
            tx,
            context,
          ),
        ).rejects.toBeInstanceOf(
          UnprocessableEntityException,
        );

        expect(evaluateVoucher).not.toHaveBeenCalled();

        expect(evaluateMembership).not.toHaveBeenCalled();
      },
    );
  });

  describe('NONE isolation', () => {
    it('does not call either promotion dependency', async () => {
      const result = await service.evaluate(
        {
          promotionType: PromotionType.NONE,
        },
        subtotal,
        tx,
        context,
      );

      expect(result).toMatchObject({
        promotionType: PromotionType.NONE,
        promotionPercent: 0,
        discountAmount: 0,
        requiresVerification: false,
        voucherCode: null,
      });

      expect(evaluateVoucher).not.toHaveBeenCalled();

      expect(evaluateMembership).not.toHaveBeenCalled();
    });
  });

  describe('VOUCHER isolation', () => {
    it('delegates exclusively to M05', async () => {
      evaluateVoucher.mockResolvedValue({
        promotionType: PromotionType.VOUCHER,
        promotionPercent: 10,
        discountAmount: 70_000,
        voucherCode: 'FORHER10',
        voucherId: 1,
        voucherVersion: 1,
      });

      const result = await service.evaluate(
        {
          promotionType: PromotionType.VOUCHER,
          voucherCode: 'FORHER10',
        },
        subtotal,
        tx,
        context,
      );

      expect(evaluateVoucher).toHaveBeenCalledTimes(1);

      expect(evaluateVoucher).toHaveBeenCalledWith(
        {
          code: 'FORHER10',
          merchandiseSubtotal: subtotal,
          promotionType: PromotionType.VOUCHER,
        },
        tx,
      );

      expect(evaluateMembership).not.toHaveBeenCalled();

      expect(result).toMatchObject({
        promotionType: PromotionType.VOUCHER,
        promotionPercent: 10,
        discountAmount: 70_000,
        requiresVerification: false,
        voucherCode: 'FORHER10',
        voucherId: 1,
        voucherVersion: 1,
      });

      expect(result).not.toHaveProperty('birthdayYear');

      expect(result).not.toHaveProperty('membershipTier');
    });

    it('does not fall back to MEMBER or BIRTHDAY after voucher rejection', async () => {
      const error = new UnprocessableEntityException(
        'Voucher unavailable',
      );

      evaluateVoucher.mockRejectedValue(error);

      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.VOUCHER,
            voucherCode: 'INVALID',
          },
          subtotal,
          tx,
          context,
        ),
      ).rejects.toBe(error);

      expect(evaluateVoucher).toHaveBeenCalledTimes(1);

      expect(evaluateMembership).not.toHaveBeenCalled();
    });
  });

  describe('MEMBER isolation', () => {
    it('delegates exclusively to M09 MEMBER', async () => {
      evaluateMembership.mockResolvedValue({
        eligible: true,
        tier: 'SUPER_VIP',
        discountPercent: 15,
        discountAmount: 105_000,
        requiresVerification: false,
        policyVersion: 1,
        profileId: 1,
      });

      const result = await service.evaluate(
        {
          promotionType: PromotionType.MEMBER,
        },
        subtotal,
        tx,
        context,
      );

      expect(evaluateMembership).toHaveBeenCalledTimes(1);

      expect(evaluateMembership).toHaveBeenCalledWith(
        {
          userId: context.userId,
          promotionType: 'MEMBER',
          lines: context.lines,
          hasVoucher: false,
        },
        tx,
      );

      expect(evaluateVoucher).not.toHaveBeenCalled();

      expect(result).toMatchObject({
        promotionType: PromotionType.MEMBER,
        promotionPercent: 15,
        discountAmount: 105_000,
        requiresVerification: false,
        voucherCode: null,
        membershipTier: 'SUPER_VIP',
        membershipPolicyVersion: 1,
        memberProfileId: 1,
      });

      expect(result).not.toHaveProperty('birthdayYear');

      expect(result).not.toHaveProperty('voucherId');
    });

    it('does not fall back to another promotion when MEMBER is unavailable', async () => {
      evaluateMembership.mockResolvedValue({
        eligible: false,
        reason: 'NOT_ELIGIBLE',
      });

      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.MEMBER,
          },
          subtotal,
          tx,
          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(evaluateMembership).toHaveBeenCalledTimes(1);

      expect(evaluateVoucher).not.toHaveBeenCalled();
    });
  });

  describe('BIRTHDAY isolation', () => {
    it('delegates exclusively to M09 BIRTHDAY when verification is pending', async () => {
      evaluateMembership.mockResolvedValue({
        eligible: false,
        reason: 'VERIFICATION_REQUIRED',
        tier: 'SUPER_VIP',
        discountPercent: 0,
        discountAmount: 0,
        requiresVerification: true,
        policyVersion: 1,
        profileId: 1,
        birthdayYear: 2026,
      });

      const result = await service.evaluate(
        {
          promotionType: PromotionType.BIRTHDAY,
        },
        subtotal,
        tx,
        context,
      );

      expect(evaluateMembership).toHaveBeenCalledTimes(1);

      expect(evaluateMembership).toHaveBeenCalledWith(
        {
          userId: context.userId,
          promotionType: 'BIRTHDAY',
          lines: context.lines,
          hasVoucher: false,
        },
        tx,
      );

      expect(evaluateVoucher).not.toHaveBeenCalled();

      expect(result).toMatchObject({
        promotionType: PromotionType.BIRTHDAY,
        promotionPercent: 0,
        discountAmount: 0,
        requiresVerification: true,
        voucherCode: null,
        membershipTier: 'SUPER_VIP',
        membershipPolicyVersion: 1,
        memberProfileId: 1,
        birthdayYear: 2026,
      });

      expect(result).not.toHaveProperty('voucherId');
    });

    it('does not combine a confirmed birthday discount with MEMBER or VOUCHER', async () => {
      evaluateMembership.mockResolvedValue({
        eligible: true,
        tier: 'SUPER_VIP',
        discountPercent: 20,
        discountAmount: 140_000,
        requiresVerification: false,
        policyVersion: 1,
        profileId: 1,
        birthdayYear: 2026,
      });

      const result = await service.evaluate(
        {
          promotionType: PromotionType.BIRTHDAY,
        },
        subtotal,
        tx,
        context,
      );

      expect(evaluateMembership).toHaveBeenCalledTimes(1);

      expect(evaluateVoucher).not.toHaveBeenCalled();

      expect(result).toMatchObject({
        promotionType: PromotionType.BIRTHDAY,
        promotionPercent: 20,
        discountAmount: 140_000,
        requiresVerification: false,
        birthdayYear: 2026,
      });
    });

    it('does not fall back to MEMBER when birthday usage has already been claimed', async () => {
      evaluateMembership.mockResolvedValue({
        eligible: false,
        reason: 'BIRTHDAY_ALREADY_CLAIMED',
        tier: 'SUPER_VIP',
        profileId: 1,
        birthdayYear: 2026,
        policyVersion: 1,
      });

      await expect(
        service.evaluate(
          {
            promotionType: PromotionType.BIRTHDAY,
          },
          subtotal,
          tx,
          context,
        ),
      ).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(evaluateMembership).toHaveBeenCalledTimes(1);

      expect(evaluateVoucher).not.toHaveBeenCalled();
    });
  });
});
