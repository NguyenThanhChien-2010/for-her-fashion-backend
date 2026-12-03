import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { BANNER_LINK_PATTERN, BANNER_POSITIONS, BannerPositionValue } from '../banner.constants';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';

export class BannerCreateDto {
  @ApiProperty({ example: '123', pattern: POSITIVE_INT32_ID_PATTERN.source })
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  fileId!: string;

  @ApiPropertyOptional({ example: 'Vẻ đẹp tự nhiên', nullable: true, maxLength: 200 })
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(200)
  title?: string | null;

  @ApiPropertyOptional({ example: 'Thời trang dành cho những khoảnh khắc của bạn.', nullable: true, maxLength: 2000 })
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ example: 'Khám phá bộ sưu tập', nullable: true, maxLength: 100 })
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(100)
  buttonText?: string | null;

  @ApiPropertyOptional({ example: '/products?isNew=true', nullable: true, maxLength: 2048 })
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(2048)
  @Matches(BANNER_LINK_PATTERN)
  linkUrl?: string | null;

  @ApiProperty({ enum: BANNER_POSITIONS, example: 'HOME_HERO' })
  @IsEnum(BANNER_POSITIONS)
  position!: BannerPositionValue;

  @ApiPropertyOptional({ example: 0, default: 0, minimum: 0, maximum: 2147483647 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  sortOrder?: number;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
