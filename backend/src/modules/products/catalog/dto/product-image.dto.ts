import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';

export class ProductImageDto {
  @ApiProperty({
    example: '10',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
    description: 'ID file đã upload với mục đích PRODUCT.',
  })
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  fileId!: string;

  @ApiProperty({
    example: '2',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
    description: 'ID màu gắn với ảnh.',
  })
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  colorId!: string;
}
