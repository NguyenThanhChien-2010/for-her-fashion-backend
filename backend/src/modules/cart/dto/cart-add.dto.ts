import { IsInt, IsString, Matches, Max, Min } from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';

export class CartAddDto {
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN, {
    message: 'variantId phải là số nguyên dương trong phạm vi hỗ trợ.',
  })
  variantId!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  quantity!: number;
}
