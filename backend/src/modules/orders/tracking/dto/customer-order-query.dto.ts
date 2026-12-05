import { Transform } from 'class-transformer';
import { IsInt, IsString, Matches, Max, Min } from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';

// Parse only decimal integer query strings; never coerce arrays or booleans.
function parseQueryInteger(value: unknown): unknown {
  if (typeof value === 'string' && /^[0-9]+$(?![\s\S])/.test(value)) {
    return Number(value);
  }
  return value;
}

export class CustomerOrderQueryDto {
  @Transform(({ value }: { value: unknown }) => parseQueryInteger(value))
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  page = 1;

  @Transform(({ value }: { value: unknown }) => parseQueryInteger(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class CustomerOrderParamsDto {
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  @Matches(/^[0-9]+$(?![\s\S])/)
  orderId!: string;
}
