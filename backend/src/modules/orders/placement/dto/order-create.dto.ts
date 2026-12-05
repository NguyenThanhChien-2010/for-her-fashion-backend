import {
  IsBoolean,
  IsDefined,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../../common/validators/positive-int32-id';

import {
  MAX_VND_AMOUNT,
} from '../../../vouchers/voucher.rules';

import {
  ORDER_NOTE_MAX_LENGTH,
} from '../order-placement.constants';

export class OrderCreateDto {
  @IsDefined()
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  quoteId!: string;

  @IsDefined()
  @IsInt()
  @Min(0)
  @Max(MAX_VND_AMOUNT)
  confirmedTotalAmount!: number;

  @IsDefined()
  @IsBoolean()
  confirmed!: boolean;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(ORDER_NOTE_MAX_LENGTH)
  note?: string;
}
