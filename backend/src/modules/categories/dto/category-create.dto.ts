
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';

export class CategoryCreateDto {
  @ApiProperty({ example: 'Áo dài', maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ example: 'ao-dai', maxLength: 191 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(191)
  slug!: string;

  @ApiPropertyOptional({
    example: '1',
    nullable: true,
    description: 'ID danh mục cha dạng chuỗi Int32 dương.',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
  })
  @ValidateIf((_object, value: unknown) => value != null)
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  parentId?: string | null;

  @ApiProperty({ example: true })
  @IsBoolean()
  isVisible!: boolean;
}
