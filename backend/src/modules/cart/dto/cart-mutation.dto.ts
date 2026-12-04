import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';

class CartVersionDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  version!: number;
}

export class CartItemParamsDto {
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  itemId!: string;
}

export class CartQuantityDto extends CartVersionDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  quantity!: number;
}

export class CartSelectionDto extends CartVersionDto {
  @IsArray()
  @ArrayUnique()
  @Matches(POSITIVE_INT32_ID_PATTERN, { each: true })
  selectedItemIds!: string[];
}

export class CartDeleteDto extends CartVersionDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @Matches(POSITIVE_INT32_ID_PATTERN, { each: true })
  itemIds!: string[];

  @IsBoolean()
  confirmed!: boolean;
}
