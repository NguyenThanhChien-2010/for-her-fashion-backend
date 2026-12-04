import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import { PrismaService } from '../prisma/prisma.service';
import type { MembershipPolicyUpdateDto } from './dto/membership.dto';
import {
  defaultTierRules,
  initialPolicy,
  isPrismaUniqueConflict,
  maxMembershipThreshold,
  rankedTiers,
  tierNames,
} from './membership.rules';
import type {
  MembershipPolicyView,
  MembershipTierRule,
} from './membership.rules';

type TierRuleFields = Partial<Record<keyof MembershipTierRule, unknown>>;

function matchesTier(
  value: unknown,
  tier: MembershipTierRule['tier'],
): value is TierRuleFields {
  return (
    typeof value === 'object' &&
    value !== null &&
    'tier' in value &&
    value.tier === tier
  );
}

function isDiscountPercent(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    value >= 0 &&
    value <= 100 &&
    new Prisma.Decimal(value).decimalPlaces() <= 2
  );
}

function readTierRules(value: unknown): MembershipTierRule[] | undefined {
  if (!Array.isArray(value) || value.length !== rankedTiers.length) return;

  const rules: MembershipTierRule[] = [];
  let previousThreshold = -1;
  for (const tier of rankedTiers) {
    const rule = value.find((item: unknown): item is TierRuleFields =>
      matchesTier(item, tier),
    );
    if (!rule) return;

    const { threshold, regularDiscountPercent, birthdayDiscountPercent } = rule;
    if (
      typeof threshold !== 'number' ||
      !Number.isSafeInteger(threshold) ||
      threshold <= previousThreshold ||
      threshold > maxMembershipThreshold ||
      !isDiscountPercent(regularDiscountPercent) ||
      !isDiscountPercent(birthdayDiscountPercent)
    )
      return;

    rules.push({
      tier,
      threshold,
      regularDiscountPercent,
      birthdayDiscountPercent,
    });
    previousThreshold = threshold;
  }
  return rules;
}

@Injectable()
export class MembershipPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrent(
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<MembershipPolicyView> {
    const policy = await tx.membershipPolicy.findFirst({
      where: { effectiveFrom: { lte: new Date() } },
      orderBy: { version: 'desc' },
    });
    const tiers = policy
      ? readTierRules(policy.tierRules)
      : defaultTierRules.map((rule) => ({ ...rule }));
    if (!tiers) {
      throw new InternalServerErrorException(
        apiErrorPayload(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'Cấu hình hạng của chính sách thành viên đang hiệu lực không hợp lệ.',
        ),
      );
    }
    return {
      ...initialPolicy,
      ...(policy && {
        version: policy.version,
        birthdayWindowDaysBefore: policy.birthdayDaysBefore,
        birthdayWindowDaysAfter: policy.birthdayDaysAfter,
        unrankedBirthdayThreshold: policy.unrankedBirthdayThreshold.toNumber(),
        unrankedBirthdayDiscountPercent:
          policy.unrankedBirthdayPercent.toNumber(),
      }),
      tiers,
    };
  }

  async update(actorId: number, dto: MembershipPolicyUpdateDto) {
    const tiers = readTierRules(dto.tiers);
    if (!tiers) {
      throw new UnprocessableEntityException(
        apiErrorPayload(
          ErrorCode.BUSINESS_RULE_VIOLATION,
          'Cần đủ ba hạng LOYAL, VIP và SUPER_VIP với ngưỡng tăng dần. Mức giảm từ 0 đến 100% và tối đa hai chữ số thập phân.',
        ),
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await this.getCurrent(tx);
        if (before.version !== dto.version) throw this.versionConflict();

        const latest = await tx.membershipPolicy.findFirst({
          orderBy: { version: 'desc' },
        });
        if (latest && latest.version !== before.version)
          throw this.versionConflict();

        const policyData = {
          birthdayDaysBefore: before.birthdayWindowDaysBefore,
          birthdayDaysAfter: before.birthdayWindowDaysAfter,
          unrankedBirthdayThreshold: before.unrankedBirthdayThreshold,
          unrankedBirthdayPercent: before.unrankedBirthdayDiscountPercent,
        };
        if (!latest) {
          await tx.membershipPolicy.create({
            data: {
              ...policyData,
              tierRules: before.tiers,
              version: before.version,
              effectiveFrom: new Date(0),
            },
          });
        }
        const after = { ...before, version: before.version + 1, tiers };
        await tx.membershipPolicy.create({
          data: {
            ...policyData,
            tierRules: after.tiers,
            version: after.version,
            effectiveFrom: new Date(),
            createdBy: actorId,
          },
        });
        for (const [index, rule] of tiers.entries()) {
          const fields = {
            minSpent: rule.threshold,
            regularDiscountPercent: rule.regularDiscountPercent,
            birthdayDiscountPercent: rule.birthdayDiscountPercent,
          };
          const existing = await tx.membershipTier.updateMany({
            where: { name: { in: tierNames[rule.tier] } },
            data: fields,
          });
          if (existing.count === 0) {
            await tx.membershipTier.upsert({
              where: { name: rule.tier },
              create: { name: rule.tier, sortOrder: index + 1, ...fields },
              update: fields,
            });
          }
        }
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'MEMBERSHIP_POLICY_UPDATE',
            entityType: 'MEMBERSHIP_POLICY',
            entityId: String(after.version),
            before: { ...before },
            after: { ...after, reason: dto.reason },
          },
        });
        return after;
      });
    } catch (error) {
      if (isPrismaUniqueConflict(error)) throw this.versionConflict();
      throw error;
    }
  }

  private versionConflict() {
    return new ConflictException(
      apiErrorPayload(
        ErrorCode.VERSION_CONFLICT,
        'Phiên bản chính sách đã thay đổi. Vui lòng tải lại chính sách thành viên.',
      ),
    );
  }
}
