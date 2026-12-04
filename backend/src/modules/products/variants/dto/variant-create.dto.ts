
import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';

export class VariantCreateDto {
  @ApiProperty({
    example: '1',
    description: 'ID màu chuẩn dạng chuỗi Int32 dương.',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
  })
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  colorId!: string;

  @ApiProperty({
    example: 'S',
    description: 'Mã kích thước đã có trong bảng sizes.',
    maxLength: 10,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(10)
  sizeCode!: string;
}
