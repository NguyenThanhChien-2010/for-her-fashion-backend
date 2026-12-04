import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  BirthdayUsageStatus,
  DeliveryStatus,
  LoyaltyEntryType,
  Prisma,
  PromotionType,
} from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { MembershipPolicyService } from './membership-policy.service';
import {
  birthdayCycle,
  birthdayEventPrefix,
  confirmedDelivery,
  discountRates,
  isPrismaUniqueConflict,
  lockMemberProfile,
  membershipSyncStatus,
  sourceChannel,
  tierCode,
} from './membership.rules';
import type { MembershipTierCode } from './membership.rules';

// M08 cung cấp kết quả đối chiếu nguồn cho đúng hồ sơ và kỳ sinh nhật.
export interface BirthdaySourceVerification {
  sourceCustomerId: string;
  birthdayYear: number;
  status: 'CLEAR' | 'USED' | 'PENDING';
}

export interface MembershipDiscountInput {
  userId: number;
  promotionType: 'MEMBER' | 'BIRTHDAY';
  lines: ReadonlyArray<{
    quantity: number;
    originalUnitPrice: Prisma.Decimal | number;
    unitPrice: Prisma.Decimal | number;
    discountPercent: number;
  }>;
  hasVoucher?: boolean;
  birthdayVerification?: BirthdaySourceVerification;
}

type DiscountReason =
  | 'NOT_ELIGIBLE'
  | 'VERIFICATION_REQUIRED'
  | 'OUTSIDE_BIRTHDAY_WINDOW'
  | 'BIRTHDAY_ALREADY_CLAIMED'
  | 'NO_FULL_PRICE_ITEMS'
  | 'PROMOTION_NOT_STACKABLE';

export interface MembershipDiscountResult {
  promotionType: MembershipDiscountInput['promotionType'];
  eligible: boolean;
  requiresVerification: boolean;
  reason: DiscountReason | null;
  profileId: number | null;
  birthdayYear: number | null;
  tier: MembershipTierCode;
  policyVersion: number;
  discountPercent: number;
  discountAmount: number;
}

@Injectable()
export class MembershipBenefitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: MembershipPolicyService,
  ) {}

  async evaluate(
    input: MembershipDiscountInput,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<MembershipDiscountResult> {
    const [policy, profile] = await Promise.all([
      this.policies.getCurrent(tx),
      tx.memberProfile.findUnique({
        where: { userId: input.userId },
        include: { tier: true },
      }),
    ]);
    const verified = membershipSyncStatus(profile) === 'CONFIRMED';
    const tier = verified ? tierCode(profile?.tier?.name) : 'UNRANKED';
    const base = {
      promotionType: input.promotionType,
      tier,
      policyVersion: policy.version,
      profileId: profile?.id ?? null,
    };
    const unavailable = (
      reason: DiscountReason,
      birthdayYear: number | null = null,
    ): MembershipDiscountResult => ({
      ...base,
      eligible: false,
      requiresVerification: reason === 'VERIFICATION_REQUIRED',
      reason,
      birthdayYear,
      discountAmount: 0,
      discountPercent: 0,
    });

    if (input.hasVoucher) return unavailable('PROMOTION_NOT_STACKABLE');
    if (!profile || !verified) return unavailable('VERIFICATION_REQUIRED');

    const rates = discountRates(policy, tier, profile.totalSpent);
    const isBirthday = input.promotionType === PromotionType.BIRTHDAY;
    const discountPercent = isBirthday
      ? rates.birthdayDiscountPercent
      : rates.regularDiscountPercent;
    if (discountPercent <= 0) return unavailable('NOT_ELIGIBLE');

    const fullPriceSubtotal = input.lines.reduce((subtotal, line) => {
      const original = new Prisma.Decimal(line.originalUnitPrice);
      const price = new Prisma.Decimal(line.unitPrice);
      if (
        !Number.isSafeInteger(line.quantity) ||
        line.quantity < 1 ||
        !price.isFinite() ||
        !price.isInteger() ||
        !price.gt(0) ||
        !price.eq(original) ||
        line.discountPercent !== 0
      )
        return subtotal;
      return subtotal.plus(price.mul(line.quantity));
    }, new Prisma.Decimal(0));
    if (fullPriceSubtotal.isZero()) return unavailable('NO_FULL_PRICE_ITEMS');

    let birthdayYear: number | null = null;
    if (isBirthday) {
      if (!profile.dateOfBirth || !profile.dateOfBirthVerifiedAt)
        return unavailable('VERIFICATION_REQUIRED');
      const cycle = birthdayCycle(profile.dateOfBirth, new Date(), policy);
      birthdayYear = cycle.year;
      if (!cycle.inWindow)
        return unavailable('OUTSIDE_BIRTHDAY_WINDOW', birthdayYear);

      const usage = await this.findActiveUsage(tx, profile.id, birthdayYear);
      if (
        usage?.status === BirthdayUsageStatus.HELD ||
        usage?.status === BirthdayUsageStatus.USED
      ) {
        return unavailable('BIRTHDAY_ALREADY_CLAIMED', birthdayYear);
      }
      const verification = input.birthdayVerification;
      if (
        verification?.sourceCustomerId !== profile.sourceCustomerId ||
        verification?.birthdayYear !== birthdayYear ||
        verification.status === 'PENDING' ||
        (usage?.status === BirthdayUsageStatus.PENDING_VERIFICATION &&
          usage.orderId !== null)
      ) {
        return unavailable('VERIFICATION_REQUIRED', birthdayYear);
      }
      if (verification.status === 'USED')
        return unavailable('BIRTHDAY_ALREADY_CLAIMED', birthdayYear);
    }

    return {
      ...base,
      eligible: true,
      requiresVerification: false,
      reason: null,
      birthdayYear,
      discountPercent,
      discountAmount: fullPriceSubtotal
        .mul(discountPercent)
        .div(100)
        .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
        .toNumber(),
    };
  }

  // M06 gọi trong cùng giao dịch ghi đơn, sau khi lưu số tiền và phiên bản chính sách.
  async reserveBirthday(
    tx: Prisma.TransactionClient,
    orderId: number,
    input: MembershipDiscountInput,
  ) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (
      order.userId !== input.userId ||
      order.promotionType !== PromotionType.BIRTHDAY ||
      input.promotionType !== PromotionType.BIRTHDAY ||
      order.voucherId !== null ||
      order.voucherCode !== null
    ) {
      throw this.unavailable('Đơn hàng không khớp với ưu đãi sinh nhật.');
    }
    const profile = await tx.memberProfile.findUnique({
      where: { userId: input.userId },
      select: { id: true, version: true },
    });
    if (!profile)
      throw this.unavailable('Hồ sơ thành viên chưa được xác minh.');
    const lockedVersion = await lockMemberProfile(tx, profile.id);

    const existing = await tx.birthdayUsage.findUnique({ where: { orderId } });
    if (existing) {
      if (
        existing.profileId !== profile.id ||
        (existing.status !== BirthdayUsageStatus.HELD &&
          existing.status !== BirthdayUsageStatus.USED)
      )
        throw this.claimConflict();
      return existing;
    }
    if (lockedVersion !== profile.version) {
      throw this.unavailable(
        'Hồ sơ thành viên đã thay đổi. Vui lòng tính lại số tiền thanh toán.',
      );
    }
    if (
      order.status === 'CANCELLED' ||
      order.deliveryStatus !== DeliveryStatus.NOT_SHIPPED
    ) {
      throw this.unavailable(
        'Trạng thái đơn hàng không cho phép giữ lượt sinh nhật.',
      );
    }

    const result = await this.evaluate(input, tx);
    if (result.reason === 'BIRTHDAY_ALREADY_CLAIMED')
      throw this.claimConflict();
    if (
      !result.eligible ||
      result.profileId !== profile.id ||
      result.birthdayYear === null
    ) {
      throw this.unavailable('Ưu đãi sinh nhật chưa đủ điều kiện để xác nhận.');
    }
    if (
      order.membershipPolicyVersion !== result.policyVersion ||
      order.membershipTierName !== result.tier ||
      !order.promotionPercent?.eq(result.discountPercent) ||
      !order.discountAmount.eq(result.discountAmount)
    ) {
      throw this.unavailable(
        'Ưu đãi sinh nhật đã thay đổi. Vui lòng tính lại số tiền thanh toán.',
      );
    }

    try {
      const pending = await this.findActiveUsage(
        tx,
        profile.id,
        result.birthdayYear,
      );
      if (pending) {
        if (
          pending.status !== BirthdayUsageStatus.PENDING_VERIFICATION ||
          pending.orderId !== null
        )
          throw this.claimConflict();
        return await tx.birthdayUsage.update({
          where: {
            id: pending.id,
            version: pending.version,
            status: BirthdayUsageStatus.PENDING_VERIFICATION,
          },
          data: {
            orderId,
            status: BirthdayUsageStatus.HELD,
            sourceInvoiceId: null,
            heldAt: new Date(),
            version: { increment: 1 },
          },
        });
      }
      return await tx.birthdayUsage.create({
        data: {
          profileId: profile.id,
          birthdayYear: result.birthdayYear,
          orderId,
          status: BirthdayUsageStatus.HELD,
        },
      });
    } catch (error) {
      if (
        isPrismaUniqueConflict(error) ||
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2025')
      ) {
        throw this.claimConflict();
      }
      throw error;
    }
  }

  async markBirthdayUsed(tx: Prisma.TransactionClient, orderId: number) {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { birthdayUsage: true },
    });
    const usage = order.birthdayUsage;
    if (!usage || !order.deliveredAt || !confirmedDelivery(order)) return false;
    await lockMemberProfile(tx, usage.profileId);
    const changed = await tx.birthdayUsage.updateMany({
      where: { id: usage.id, status: BirthdayUsageStatus.HELD, activeSlot: 1 },
      data: {
        status: BirthdayUsageStatus.USED,
        usedAt: order.deliveredAt,
        version: { increment: 1 },
      },
    });
    if (!changed.count) return false;
    await this.logUsage(tx, {
      profileId: usage.profileId,
      usageId: usage.id,
      occurredAt: order.deliveredAt,
      orderId,
      channel: 'ONLINE',
    });
    return true;
  }

  async releaseBirthday(tx: Prisma.TransactionClient, orderId: number) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (
      order.status !== 'CANCELLED' ||
      order.deliveredAt ||
      order.deliveryStatus !== DeliveryStatus.NOT_SHIPPED
    )
      return false;
    const released = await tx.birthdayUsage.updateMany({
      where: { orderId, status: BirthdayUsageStatus.HELD, activeSlot: 1 },
      data: {
        status: BirthdayUsageStatus.RELEASED,
        activeSlot: null,
        releasedAt: new Date(),
        version: { increment: 1 },
      },
    });
    return released.count === 1;
  }

  // M08 chỉ gọi khi hóa đơn nguồn xác nhận đã dùng ưu đãi sinh nhật tại cửa hàng.
  async recordOfflineBirthdayUsage(
    tx: Prisma.TransactionClient,
    invoiceRecordId: number,
  ) {
    const invoice = await tx.sourceInvoice.findUniqueOrThrow({
      where: { id: invoiceRecordId },
    });
    if (
      !invoice.verifiedAt ||
      invoice.memberProfileId === null ||
      sourceChannel(invoice.channel) !== 'OFFLINE' ||
      invoice.webOrderId !== null
    ) {
      throw this.unavailable(
        'Hóa đơn sinh nhật tại cửa hàng chưa được xác minh.',
      );
    }
    await lockMemberProfile(tx, invoice.memberProfileId);
    const profile = await tx.memberProfile.findUniqueOrThrow({
      where: { id: invoice.memberProfileId },
    });
    if (
      membershipSyncStatus(profile) !== 'CONFIRMED' ||
      profile.sourceCustomerId !== invoice.sourceCustomerId ||
      !profile.dateOfBirth ||
      !profile.dateOfBirthVerifiedAt
    ) {
      throw this.unavailable(
        'Thông tin sinh nhật hoặc hồ sơ nguồn chưa được xác minh.',
      );
    }
    const policy = await this.policies.getCurrent(tx);
    const cycle = birthdayCycle(
      profile.dateOfBirth,
      invoice.occurredAt,
      policy,
    );
    if (!cycle.inWindow)
      throw this.unavailable('Hóa đơn nằm ngoài kỳ sinh nhật.');

    const existing = await this.findActiveUsage(tx, profile.id, cycle.year);
    if (
      existing?.status === BirthdayUsageStatus.USED &&
      existing.sourceInvoiceId === invoice.sourceInvoiceId &&
      existing.orderId === null
    )
      return existing;
    if (
      existing &&
      (existing.status !== BirthdayUsageStatus.PENDING_VERIFICATION ||
        existing.orderId !== null)
    )
      throw this.claimConflict();

    const details = {
      sourceInvoiceId: invoice.sourceInvoiceId,
      status: BirthdayUsageStatus.USED,
      usedAt: invoice.occurredAt,
    };
    const usage = existing
      ? await tx.birthdayUsage.update({
          where: {
            id: existing.id,
            version: existing.version,
            status: BirthdayUsageStatus.PENDING_VERIFICATION,
          },
          data: { ...details, version: { increment: 1 } },
        })
      : await tx.birthdayUsage.create({
          data: { ...details, profileId: profile.id, birthdayYear: cycle.year },
        });
    await this.logUsage(tx, {
      profileId: profile.id,
      usageId: usage.id,
      occurredAt: invoice.occurredAt,
      sourceInvoiceId: invoice.sourceInvoiceId,
      channel: 'OFFLINE',
    });
    return usage;
  }

  private findActiveUsage(
    tx: Prisma.TransactionClient,
    profileId: number,
    birthdayYear: number,
  ) {
    return tx.birthdayUsage.findUnique({
      where: {
        profileId_birthdayYear_activeSlot: {
          profileId,
          birthdayYear,
          activeSlot: 1,
        },
      },
    });
  }

  private async logUsage(
    tx: Prisma.TransactionClient,
    data: {
      profileId: number;
      usageId: number;
      occurredAt: Date;
      channel: 'ONLINE' | 'OFFLINE';
      orderId?: number;
      sourceInvoiceId?: string;
    },
  ) {
    const profile = await tx.memberProfile.findUniqueOrThrow({
      where: { id: data.profileId },
      include: { tier: true },
    });
    const tier = tierCode(profile.tier?.name);
    await tx.loyaltyEntry.create({
      data: {
        memberProfileId: profile.id,
        userId: profile.userId,
        orderId: data.orderId,
        sourceSystem: 'M09',
        sourceEventKey: `${birthdayEventPrefix}${data.usageId}`,
        sourceInvoiceId: data.sourceInvoiceId,
        sourceChannel: data.channel,
        occurredAt: data.occurredAt,
        tierBefore: tier,
        tierAfter: tier,
        type: LoyaltyEntryType.ADJUST,
        spentDelta: 0,
        pointsDelta: 0,
        balanceSpent: profile.totalSpent,
        balancePoints: profile.points,
      },
    });
  }

  private unavailable(message: string) {
    return new UnprocessableEntityException(
      apiErrorPayload(ErrorCode.BUSINESS_RULE_VIOLATION, message),
    );
  }

  private claimConflict() {
    return new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        'Lượt sinh nhật của kỳ này đã được giữ hoặc sử dụng.',
      ),
    );
  }
}
