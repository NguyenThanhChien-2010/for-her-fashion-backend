import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';
import {
  MAX_VND_AMOUNT,
  normalizeVoucherCode,
  VOUCHER_CODE_PATTERN,
  VOUCHER_SORT_COLUMNS,
  VOUCHER_STATUSES,
} from '../../voucher.rules';
import type { VoucherStatus } from '../../voucher.rules';

const datePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const dateTimePattern =
  /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export class VoucherParamsDto {
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  voucherId!: string;
}

export class VoucherListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeVoucherCode(value) : value,
  )
  @IsString()
  @Length(1, 40)
  q?: string;

  @IsOptional()
  @IsIn(VOUCHER_STATUSES)
  status?: VoucherStatus;

  @IsOptional()
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  activeOn?: string;

  @IsOptional()
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  activeFrom?: string;

  @IsOptional()
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  activeTo?: string;

  @IsOptional()
  @IsIn(Object.keys(VOUCHER_SORT_COLUMNS))
  sortBy?: keyof typeof VOUCHER_SORT_COLUMNS;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}

export class VoucherCreateDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeVoucherCode(value) : value,
  )
  @IsString()
  @Matches(VOUCHER_CODE_PATTERN)
  code!: string;

  @IsNumber()
  @IsPositive()
  @Max(100)
  percent!: number;

  @IsInt()
  @Min(1)
  @Max(MAX_VND_AMOUNT)
  maxDiscountAmount!: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_VND_AMOUNT)
  minSubtotal?: number;

  @Matches(dateTimePattern)
  @IsISO8601({ strict: true, strictSeparator: true })
  startsAt!: string;

  @Matches(dateTimePattern)
  @IsISO8601({ strict: true, strictSeparator: true })
  endsAt!: string;

  @IsBoolean()
  isActive!: boolean;
}

export class VoucherPatchDto extends PartialType(VoucherCreateDto, {
  skipNullProperties: false,
}) {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  version!: number;
}
