import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import {
  historyTypes,
  maxMembershipThreshold,
  membershipTiers,
  rankedTiers,
  syncStatuses,
} from '../membership.rules';
import type {
  MembershipHistoryType,
  MembershipSyncStatus,
  MembershipTierCode,
  MembershipTierRule,
} from '../membership.rules';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class MembershipAccountParamsDto {
  @Matches(POSITIVE_INT32_ID_PATTERN)
  accountId!: string;
}

export class MembershipPageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class AdminMembershipHistoryQueryDto extends MembershipPageDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 191)
  q?: string;

  @IsOptional()
  @IsIn(membershipTiers)
  tier?: MembershipTierCode;

  @IsOptional()
  @IsIn(syncStatuses)
  syncStatus?: MembershipSyncStatus;

  @IsOptional()
  @IsIn(historyTypes)
  type?: MembershipHistoryType;

  @IsOptional()
  @Matches(datePattern)
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @Matches(datePattern)
  @IsDateString({ strict: true })
  to?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder: 'asc' | 'desc' = 'desc';
}

class MembershipTierRuleDto implements MembershipTierRule {
  @IsIn(rankedTiers)
  tier!: (typeof rankedTiers)[number];

  @IsInt()
  @Min(0)
  @Max(maxMembershipThreshold)
  threshold!: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  regularDiscountPercent!: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  birthdayDiscountPercent!: number;
}

export class MembershipPolicyUpdateDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_646)
  version!: number;

  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => MembershipTierRuleDto)
  tiers!: MembershipTierRuleDto[];

  @Transform(trimString)
  @IsString()
  @Length(1, 2000)
  reason!: string;
}
