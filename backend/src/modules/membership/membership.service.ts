import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LoyaltyEntryType, Prisma, SyncState, UserRole } from '@prisma/client';
import type { LoyaltyEntry } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { MembershipPolicyService } from './membership-policy.service';
import type {
  AdminMembershipHistoryQueryDto,
  MembershipPageDto,
} from './dto/membership.dto';
import {
  birthdayEventPrefix,
  discountRates,
  membershipSyncStatus,
  sourceChannel,
  tierCode,
  tierNames,
  vietnamDateStart,
} from './membership.rules';
import type {
  MembershipHistoryType,
  MembershipSyncStatus,
} from './membership.rules';

const birthdayEvents: Prisma.LoyaltyEntryWhereInput = {
  sourceEventKey: { startsWith: birthdayEventPrefix },
};
const entryTypes: Record<MembershipHistoryType, Prisma.LoyaltyEntryWhereInput> =
{
  ACCRUAL: { type: LoyaltyEntryType.EARN },
  RETURN_ADJUSTMENT: { type: LoyaltyEntryType.REVERSE },
  TIER_CHANGE: { type: LoyaltyEntryType.ADJUST, NOT: birthdayEvents },
  BIRTHDAY_USAGE: { type: LoyaltyEntryType.ADJUST, ...birthdayEvents },
};

const confirmedIdentity: Prisma.MemberProfileWhereInput = {
  sourceSyncStatus: SyncState.CONFIRMED,
  verifiedPhone: { not: null },
  sourceCustomerId: { not: null },
};
const profileStatuses: Record<
  MembershipSyncStatus,
  Prisma.MemberProfileWhereInput
> = {
  CONFIRMED: confirmedIdentity,
  PENDING: { sourceSyncStatus: SyncState.PENDING },
  NEEDS_VERIFICATION: {
    sourceSyncStatus: { not: SyncState.PENDING },
    NOT: confirmedIdentity,
  },
};

const historyWithProfile = {
  memberProfile: {
    include: {
      tier: true,
      user: { select: { id: true, fullName: true, email: true, phone: true } },
    },
  },
} satisfies Prisma.LoyaltyEntryInclude;

function historyFields(entry: LoyaltyEntry) {
  let type: MembershipHistoryType;
  switch (entry.type) {
    case LoyaltyEntryType.EARN:
      type = 'ACCRUAL';
      break;
    case LoyaltyEntryType.REVERSE:
      type = 'RETURN_ADJUSTMENT';
      break;
    default:
      type = entry.sourceEventKey.startsWith(birthdayEventPrefix)
        ? 'BIRTHDAY_USAGE'
        : 'TIER_CHANGE';
  }
  return { id: String(entry.id), type, occurredAt: entry.occurredAt };
}

@Injectable()
export class MembershipService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: MembershipPolicyService,
  ) { }

  async getMine(userId: number) {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.memberProfile.findUnique({
        where: { userId },
        include: { tier: true },
      });
      const syncStatus = membershipSyncStatus(profile);
      if (!profile || syncStatus !== 'CONFIRMED') {
        return {
          tier: 'UNRANKED',
          accumulatedRevenue: null,
          regularDiscountPercent: 0,
          birthdayDiscountPercent: 0,
          syncStatus,
        };
      }

      const policy = await this.policies.getCurrent(tx);
      const tier = tierCode(profile.tier?.name);
      const rates = discountRates(policy, tier, profile.totalSpent);

      return {
        tier,
        accumulatedRevenue: profile.totalSpent.toNumber(),
        ...rates,
        syncStatus,
      };
    });
  }

  getMineHistory(userId: number, query: MembershipPageDto) {
    return this.accountHistory(userId, query, true);
  }

  getAccountHistory(userId: number, query: MembershipPageDto) {
    return this.accountHistory(userId, query, false);
  }

  private async accountHistory(
    userId: number,
    { page, limit }: MembershipPageDto,
    requireVerified: boolean,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: { id: userId, role: UserRole.CUSTOMER },
        select: { id: true },
      });
      if (!user)
        throw new NotFoundException(
          apiErrorPayload(
            ErrorCode.NOT_FOUND,
            'Không tìm thấy tài khoản khách hàng.',
          ),
        );

      const profile = await tx.memberProfile.findUnique({ where: { userId } });
      if (
        !profile ||
        (requireVerified && membershipSyncStatus(profile) !== 'CONFIRMED')
      ) {
        return { items: [], pagination: { page, limit, total: 0 } };
      }

      const where = { memberProfileId: profile.id };
      const total = await tx.loyaltyEntry.count({ where });
      const rows =
        page > Math.ceil(total / limit)
          ? []
          : await tx.loyaltyEntry.findMany({
            where,
            orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * limit,
            take: limit,
          });
      return {
        items: rows.map((entry) => ({
          ...historyFields(entry),
          sourceInvoiceCode: entry.sourceInvoiceId ?? undefined,
          sourceChannel: sourceChannel(entry.sourceChannel),
          amount: entry.spentDelta.toNumber(),
        })),
        pagination: { page, limit, total },
      };
    });
  }

  async listAdminHistory(query: AdminMembershipHistoryQueryDto) {
    const { page, limit, q, tier, syncStatus, type, from, to, sortOrder } =
      query;
    if (from && to && from > to) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.VALIDATION_ERROR,
          'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
        ),
      );
    }

    const profileFilters: Prisma.MemberProfileWhereInput[] = [
      { user: { is: { role: UserRole.CUSTOMER } } },
    ];
    if (syncStatus) profileFilters.push(profileStatuses[syncStatus]);
    if (tier === 'UNRANKED') {
      profileFilters.push({
        OR: [
          { tier: null },
          {
            tier: {
              name: {
                notIn: [
                  ...tierNames.LOYAL,
                  ...tierNames.VIP,
                  ...tierNames.SUPER_VIP,
                ],
              },
            },
          },
        ],
      });
    } else if (tier) {
      profileFilters.push({ tier: { name: { in: tierNames[tier] } } });
    }
    if (q) {
      const contains = q.replaceAll(/[\\%_]/g, String.raw`\$&`);
      profileFilters.push({
        OR: [
          { verifiedPhone: { contains } },
          {
            user: {
              is: {
                OR: [
                  { fullName: { contains } },
                  { email: { contains } },
                  { phone: { contains } },
                ],
              },
            },
          },
        ],
      });
    }
    const where: Prisma.LoyaltyEntryWhereInput = {
      memberProfile: { AND: profileFilters },
      ...(type && entryTypes[type]),
      occurredAt: {
        gte: from ? vietnamDateStart(from) : undefined,
        lt: to
          ? new Date(vietnamDateStart(to).getTime() + 86_400_000)
          : undefined,
      },
    };

    return this.prisma.$transaction(async (tx) => {
      const total = await tx.loyaltyEntry.count({ where });
      const rows =
        page > Math.ceil(total / limit)
          ? []
          : await tx.loyaltyEntry.findMany({
            where,
            include: historyWithProfile,
            orderBy: [{ occurredAt: sortOrder }, { id: sortOrder }],
            skip: (page - 1) * limit,
            take: limit,
          });
      return {
        items: rows.flatMap((entry) => {
          const profile = entry.memberProfile;
          if (!profile.user) return [];
          return [
            {
              ...historyFields(entry),
              accountId: String(profile.user.id),
              customerName: profile.user.fullName,
              email: profile.user.email,
              phone: profile.verifiedPhone ?? profile.user.phone,
              tier: tierCode(profile.tier?.name),
              syncStatus: membershipSyncStatus(profile),
              spentDelta: entry.spentDelta.toNumber(),
              balanceSpent: entry.balanceSpent.toNumber(),
              tierBefore: entry.tierBefore ? tierCode(entry.tierBefore) : null,
              tierAfter: entry.tierAfter ? tierCode(entry.tierAfter) : null,
              sourceInvoiceCode: entry.sourceInvoiceId,
              sourceChannel: sourceChannel(entry.sourceChannel) ?? null,
            },
          ];
        }),
        pagination: { page, limit, total },
      };
    });
  }
}
