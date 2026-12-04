import { Type } from 'class-transformer';
import {
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ProductStatus } from '@prisma/client';

import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';
import { PaginationDto } from '../../../../common/swagger/api-contract.docs';

export class RecentlyViewedRecordDto {
  @ApiProperty({
    example: '123',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
    description: 'ID sản phẩm công khai vừa được xem.',
  })
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  productId!: string;
}

export class RecentlyViewedQueryDto {
  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class RecentlyViewedImageDto {
  @ApiProperty({ example: '10' })
  fileId!: string;

  @ApiProperty({ example: '2', nullable: true })
  colorId!: string | null;

  @ApiProperty({ example: 0 })
  sortOrder!: number;

  @ApiProperty({
    example: '/uploads/product-10.jpg',
    format: 'uri-reference',
  })
  url!: string;
}

export class RecentlyViewedProductDto {
  @ApiProperty({ example: '123' })
  id!: string;

  @ApiProperty({ example: 'Áo dài Mộc Tâm' })
  name!: string;

  @ApiProperty({ example: 'ao-dai-moc-tam' })
  slug!: string;

  @ApiProperty({ example: 'AD10005' })
  baseCode!: string;

  @ApiProperty({ example: '2' })
  categoryId!: string;

  @ApiProperty({ example: 350000 })
  price!: number;

  @ApiProperty({ example: 15 })
  discountPercent!: number;

  @ApiProperty({ example: true })
  isNew!: boolean;

  @ApiProperty({ example: false })
  isBestSeller!: boolean;

  @ApiPropertyOptional({ example: 'Mô tả sản phẩm' })
  description?: string;

  @ApiPropertyOptional({
    example: 'Chất liệu lụa cao cấp, cổ tròn, tay dài, phom ôm nhẹ.',
  })
  productDetails?: string;

  @ApiProperty({ enum: ProductStatus, example: ProductStatus.ACTIVE })
  status!: ProductStatus;

  @ApiProperty({ type: [String], example: ['10', '11'] })
  imageFileIds!: string[];

  @ApiPropertyOptional({ type: [RecentlyViewedImageDto] })
  images?: RecentlyViewedImageDto[];

  @ApiProperty({ example: 3 })
  version!: number;

  @ApiProperty({ example: '2026-12-01T10:30:00.000Z', format: 'date-time' })
  viewedAt!: string;
}

export class RecentlyViewedListDto {
  @ApiProperty({ type: [RecentlyViewedProductDto] })
  items!: RecentlyViewedProductDto[];

  @ApiProperty({ type: PaginationDto })
  pagination!: PaginationDto;
}
