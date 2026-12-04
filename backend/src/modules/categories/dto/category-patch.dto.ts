
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';

export class CategoryPatchDto {
  @ApiProperty({ example: 1, minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({ example: 'Áo dài truyền thống' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ example: 'ao-dai-truyen-thong' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(191)
  slug?: string;

  @ApiPropertyOptional({
    example: '2',
    nullable: true,
    description: 'ID danh mục cha dạng chuỗi Int32 dương.',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
  })
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  parentId?: string | null;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isVisible?: boolean;
}
