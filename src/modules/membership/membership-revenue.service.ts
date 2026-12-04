import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LoyaltyEntryType,
  Prisma,
  ReturnStatus,
  SyncState,
  UserRole,
} from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { MembershipPolicyService } from './membership-policy.service';
import {
  confirmedDelivery,
  isPrismaUniqueConflict,
  lockMemberProfile,
  membershipSyncStatus,
  membershipTiers,
  sourceChannel,
  tierCode,
  tierNames,
} from './membership.rules';
import type { MembershipTierRule } from './membership.rules';

const profileWithTier = {
  tier: true,
} satisfies Prisma.MemberProfileInclude;
type ProfileWithTier = Prisma.MemberProfileGetPayload<{
  include: typeof profileWithTier;
}>;

type RevenueResult = {
  status:
    'RECORDED' | 'ALREADY_RECORDED' | 'PENDING_VERIFICATION' | 'NOT_ELIGIBLE';
  entryId?: string;
};

@Injectable()
export class MembershipRevenueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: MembershipPolicyService,
  ) {}

  async recordDeliveredOrder(orderId: number): Promise<RevenueResult> {
    const invoices = await this.prisma.sourceInvoice.findMany({
      where: {
        webOrderId: orderId,
        verifiedAt: { not: null },
        channel: { in: ['ONLINE', 'OFFLINE'] },
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    let result: RevenueResult = {
      status: invoices.length ? 'NOT_ELIGIBLE' : 'PENDING_VERIFICATION',
    };
    for (const invoice of invoices) {
      const outcome = await this.recordVerifiedInvoice(invoice.id);
      if (
        outcome.status === 'RECORDED' ||
        outcome.status === 'ALREADY_RECORDED'
      )
        return outcome;
      if (outcome.status === 'PENDING_VERIFICATION') result = outcome;
    }
    return result;
  }

  async recordVerifiedInvoice(invoiceRecordId: number): Promise<RevenueResult> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const [reference] = await tx.$queryRaw<
            { memberProfileId: number | null }[]
          >`
          SELECT memberProfileId FROM source_invoices WHERE id = ${invoiceRecordId} FOR UPDATE
        `;
          if (!reference)
            throw new NotFoundException(
              apiErrorPayload(
                ErrorCode.NOT_FOUND,
                'Không tìm thấy hóa đơn nguồn.',
              ),
            );
          if (reference.memberProfileId === null)
            return { status: 'PENDING_VERIFICATION' };
          await lockMemberProfile(tx, reference.memberProfileId);

          const invoice = await tx.sourceInvoice.findUniqueOrThrow({
            where: { id: invoiceRecordId },
          });
          const channel = sourceChannel(invoice.channel);
          if (!channel || !invoice.eligibleRevenue.gt(0))
            return { status: 'NOT_ELIGIBLE' };

          const profile = await tx.memberProfile.findUniqueOrThrow({
            where: { id: reference.memberProfileId },
            include: profileWithTier,
          });
          if (
            !invoice.verifiedAt ||
            membershipSyncStatus(profile) !== 'CONFIRMED' ||
            profile.sourceCustomerId !== invoice.sourceCustomerId
          ) {
            return { status: 'PENDING_VERIFICATION' };
          }

          // Luồng M08 cần ghi webOrderId khi hóa đơn KiotViet là bản đồng bộ của đơn web.
          const orderId = invoice.webOrderId;
          let occurredAt = invoice.occurredAt;
          if (channel === 'ONLINE' || orderId !== null) {
            if (orderId === null) return { status: 'PENDING_VERIFICATION' };
            const order = await tx.order.findUniqueOrThrow({
              where: { id: orderId },
            });
            if (!confirmedDelivery(order) || !order.deliveredAt)
              return { status: 'NOT_ELIGIBLE' };
            if (profile.userId !== order.userId)
              return { status: 'PENDING_VERIFICATION' };
            occurredAt = order.deliveredAt;
          }

          const sourceEventKey = `INVOICE:${invoice.sourceInvoiceId}`;
          const previous = await tx.loyaltyEntry.findFirst({
            where: {
              type: LoyaltyEntryType.EARN,
              OR: [
                {
                  sourceSystem: invoice.sourceSystem,
                  sourceInvoiceId: invoice.sourceInvoiceId,
                },
                { sourceSystem: invoice.sourceSystem, sourceEventKey },
                ...(orderId === null ? [] : [{ orderId }]),
              ],
            },
          });
          if (previous) {
            if (previous.memberProfileId !== profile.id)
              return { status: 'PENDING_VERIFICATION' };
            // Hóa đơn có thể được cộng offline trước khi M08 xác minh liên kết với đơn web.
            if (orderId !== null && previous.orderId === null) {
              await tx.loyaltyEntry.update({
                where: { id: previous.id },
                data: { orderId },
              });
            }
            return { status: 'ALREADY_RECORDED', entryId: String(previous.id) };
          }

          const entry = await this.applyRevenue(
            tx,
            profile,
            {
              sourceSystem: invoice.sourceSystem,
              sourceEventKey,
              sourceInvoiceId: invoice.sourceInvoiceId,
              sourceChannel: orderId !== null ? 'ONLINE' : channel,
              occurredAt,
              orderId,
              type: LoyaltyEntryType.EARN,
              spentDelta: invoice.eligibleRevenue,
            },
            'VERIFIED_SOURCE_INVOICE',
          );
          return { status: 'RECORDED', entryId: String(entry.id) };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (!isPrismaUniqueConflict(error)) throw error;
      const invoice = await this.prisma.sourceInvoice.findUniqueOrThrow({
        where: { id: invoiceRecordId },
      });
      const existing = await this.prisma.loyaltyEntry.findUnique({
        where: {
          sourceSystem_sourceEventKey: {
            sourceSystem: invoice.sourceSystem,
            sourceEventKey: `INVOICE:${invoice.sourceInvoiceId}`,
          },
        },
      });
      if (!existing) throw error;
      return existing.memberProfileId === invoice.memberProfileId
        ? { status: 'ALREADY_RECORDED', entryId: String(existing.id) }
        : { status: 'PENDING_VERIFICATION' };
    }
  }

  // M11 gọi sau khi phiếu nhận hàng và mã chứng từ đã được xác minh, lưu thành công.
  async recordAcceptedReturn(
    receiptId: number,
    verifiedDocumentId: string,
  ): Promise<RevenueResult> {
    return this.prisma.$transaction(
      async (tx) => {
        const receipt = await tx.returnReceipt.findUniqueOrThrow({
          where: { id: receiptId },
          include: { request: true, items: true },
        });
        if (
          !verifiedDocumentId ||
          verifiedDocumentId !== receipt.kiotDocumentId
        )
          return { status: 'PENDING_VERIFICATION' };
        if (
          receipt.request.status !== ReturnStatus.RECEIVED &&
          receipt.request.status !== ReturnStatus.COMPLETED
        ) {
          return { status: 'NOT_ELIGIBLE' };
        }
        const accrual = await tx.loyaltyEntry.findFirst({
          where: {
            type: LoyaltyEntryType.EARN,
            orderId: receipt.request.orderId,
          },
        });
        if (!accrual) return { status: 'PENDING_VERIFICATION' };
        await lockMemberProfile(tx, accrual.memberProfileId);

        const sourceEventKey = `RECEIPT:${verifiedDocumentId}`;
        const previous = await tx.loyaltyEntry.findFirst({
          where: {
            type: LoyaltyEntryType.REVERSE,
            OR: [
              { returnReceiptId: receipt.id },
              { sourceSystem: accrual.sourceSystem, sourceEventKey },
            ],
          },
        });
        if (previous) {
          return previous.orderId === receipt.request.orderId &&
            previous.memberProfileId === accrual.memberProfileId
            ? { status: 'ALREADY_RECORDED', entryId: String(previous.id) }
            : { status: 'PENDING_VERIFICATION' };
        }

        const profile = await tx.memberProfile.findUniqueOrThrow({
          where: { id: accrual.memberProfileId },
          include: profileWithTier,
        });
        if (
          membershipSyncStatus(profile) !== 'CONFIRMED' ||
          profile.userId !== receipt.request.userId
        )
          return { status: 'PENDING_VERIFICATION' };

        const acceptedAmount = receipt.items.reduce(
          (amount, item) =>
            item.acceptedQuantity > 0
              ? amount.plus(item.netAmountDelta.abs())
              : amount,
          new Prisma.Decimal(0),
        );
        if (acceptedAmount.isZero()) return { status: 'NOT_ELIGIBLE' };

        const previousAdjustments = await tx.loyaltyEntry.aggregate({
          where: {
            memberProfileId: profile.id,
            orderId: receipt.request.orderId,
            type: LoyaltyEntryType.REVERSE,
          },
          _sum: { spentDelta: true },
        });
        const remaining = accrual.spentDelta.plus(
          previousAdjustments._sum.spentDelta ?? 0,
        );
        const adjustment = Prisma.Decimal.min(
          acceptedAmount,
          remaining,
          profile.totalSpent,
        );
        if (!adjustment.gt(0)) return { status: 'NOT_ELIGIBLE' };

        const entry = await this.applyRevenue(
          tx,
          profile,
          {
            sourceSystem: accrual.sourceSystem,
            sourceEventKey,
            sourceInvoiceId: accrual.sourceInvoiceId,
            sourceChannel: accrual.sourceChannel,
            occurredAt: receipt.receivedAt,
            orderId: receipt.request.orderId,
            returnReceiptId: receipt.id,
            type: LoyaltyEntryType.REVERSE,
            spentDelta: adjustment.negated(),
          },
          'VERIFIED_ACCEPTED_RETURN',
          receipt.actorId,
        );
        return { status: 'RECORDED', entryId: String(entry.id) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  // M08 gọi sau khi đã xác minh quyền sở hữu số điện thoại và hồ sơ nguồn.
  async linkVerifiedProfile(input: {
    profileId: number;
    userId: number;
    verifiedPhone: string;
    sourceCustomerId: string;
  }) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await lockMemberProfile(tx, input.profileId);
          const profile = await tx.memberProfile.findUniqueOrThrow({
            where: { id: input.profileId },
          });
          const user = await tx.user.findUniqueOrThrow({
            where: { id: input.userId },
          });
          if (
            membershipSyncStatus(profile) !== 'CONFIRMED' ||
            profile.verifiedPhone !== input.verifiedPhone ||
            profile.sourceCustomerId !== input.sourceCustomerId ||
            user.role !== UserRole.CUSTOMER ||
            user.phone !== input.verifiedPhone
          ) {
            throw this.linkConflict();
          }
          if (profile.userId === user.id) return profile;
          if (profile.userId !== null) throw this.linkConflict();

          const pending = await tx.memberProfile.findUnique({
            where: { userId: user.id },
          });
          if (pending) {
            const removed = await tx.memberProfile.deleteMany({
              where: {
                id: pending.id,
                userId: user.id,
                version: pending.version,
                sourceSyncStatus: SyncState.PENDING,
                sourceCustomerId: null,
                verifiedPhone: null,
                dateOfBirthVerifiedAt: null,
                sourceLastSyncedAt: null,
                totalSpent: 0,
                points: 0,
                tierId: null,
                accumulatedTierId: null,
                loyaltyEntries: { none: {} },
                sourceInvoices: { none: {} },
                birthdayUsages: { none: {} },
              },
            });
            if (removed.count !== 1) throw this.linkConflict();
          }
          const linked = await tx.memberProfile.update({
            where: { id: profile.id },
            data: {
              userId: user.id,
              dateOfBirth: profile.dateOfBirth ?? pending?.dateOfBirth,
              version: { increment: 1 },
            },
          });
          await tx.auditLog.create({
            data: {
              action: 'MEMBER_PROFILE_LINK',
              entityType: 'MEMBER_PROFILE',
              entityId: String(profile.id),
              before: { userId: null, pendingProfileId: pending?.id ?? null },
              after: {
                userId: user.id,
                sourceCustomerId: input.sourceCustomerId,
              },
            },
          });
          return linked;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (isPrismaUniqueConflict(error)) throw this.linkConflict();
      throw error;
    }
  }

  private async applyRevenue(
    tx: Prisma.TransactionClient,
    profile: ProfileWithTier,
    movement: Pick<
      Prisma.LoyaltyEntryUncheckedCreateInput,
      | 'sourceSystem'
      | 'sourceEventKey'
      | 'sourceInvoiceId'
      | 'sourceChannel'
      | 'occurredAt'
      | 'orderId'
      | 'returnReceiptId'
      | 'type'
    > & {
      spentDelta: Prisma.Decimal;
    },
    reason: 'VERIFIED_SOURCE_INVOICE' | 'VERIFIED_ACCEPTED_RETURN',
    actorId?: number,
  ) {
    const balanceSpent = profile.totalSpent.plus(movement.spentDelta);
    const policy = await this.policies.getCurrent(tx);
    const rule = [...policy.tiers]
      .reverse()
      .find((tier) => balanceSpent.gte(tier.threshold));
    const before = tierCode(profile.tier?.name);
    const accumulatedCode = rule?.tier ?? 'UNRANKED';
    const accumulatedTierId = rule ? await this.getTierId(tx, rule) : null;
    const changeEffectiveTier =
      movement.type === LoyaltyEntryType.REVERSE ||
      membershipTiers.indexOf(accumulatedCode) >
        membershipTiers.indexOf(before);
    const after = changeEffectiveTier ? accumulatedCode : before;

    await tx.memberProfile.update({
      where: { id: profile.id },
      data: {
        totalSpent: balanceSpent,
        accumulatedTierId,
        tierId: changeEffectiveTier ? accumulatedTierId : profile.tierId,
        version: { increment: 1 },
      },
    });

    const ledger = {
      ...movement,
      memberProfileId: profile.id,
      userId: profile.userId,
      tierBefore: before,
      tierAfter: after,
      pointsDelta: 0,
      balanceSpent,
      balancePoints: profile.points,
    };
    const entry = await tx.loyaltyEntry.create({ data: ledger });
    if (before !== after) {
      await tx.loyaltyEntry.create({
        data: {
          ...ledger,
          sourceSystem: 'M09',
          sourceEventKey: `TIER:${entry.id}`,
          type: LoyaltyEntryType.ADJUST,
          spentDelta: 0,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId,
        action: 'MEMBER_REVENUE_UPDATE',
        entityType: 'LOYALTY_ENTRY',
        entityId: String(entry.id),
        before: { tier: before, totalSpent: profile.totalSpent.toNumber() },
        after: {
          tier: after,
          totalSpent: balanceSpent.toNumber(),
          policyVersion: policy.version,
          reason,
          sourceEventKey: movement.sourceEventKey,
        },
      },
    });
    return entry;
  }

  private async getTierId(
    tx: Prisma.TransactionClient,
    rule: MembershipTierRule,
  ) {
    const existing = await tx.membershipTier.findFirst({
      where: { name: { in: tierNames[rule.tier] } },
      orderBy: { id: 'asc' },
    });
    if (existing) return existing.id;
    const tier = await tx.membershipTier.upsert({
      where: { name: rule.tier },
      update: {},
      create: {
        name: rule.tier,
        minSpent: rule.threshold,
        sortOrder: membershipTiers.indexOf(rule.tier),
        regularDiscountPercent: rule.regularDiscountPercent,
        birthdayDiscountPercent: rule.birthdayDiscountPercent,
      },
    });
    return tier.id;
  }

  private linkConflict() {
    return new ConflictException(
      apiErrorPayload(
        ErrorCode.CONFLICT,
        'Không thể liên kết tài khoản với hồ sơ thành viên đã xác minh.',
      ),
    );
  }
}
