
import {
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';

import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';
import { ProductImageDto } from './product-image.dto';

export const PRODUCT_API_STATUSES = [
  'ACTIVE',
  'HIDDEN',
  'DISCONTINUED',
] as const;

export type ProductApiStatus =
  (typeof PRODUCT_API_STATUSES)[number];

export class ProductCreateDto {
  @ApiProperty({
    example: 'Áo dài Mộc Tâm',
    maxLength: 255,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  @ApiProperty({
    example: 'ao-dai-moc-tam',
    maxLength: 255,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  slug!: string;

  @ApiProperty({
    example: 'AD10005',
    maxLength: 40,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  baseCode!: string;

  @ApiProperty({
    example: '2',
    description: 'ID danh mục dạng chuỗi Int32 dương.',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
  })
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  categoryId!: string;

  @ApiProperty({
    example: 350000,
    minimum: 1,
    maximum: 999999999999,
    description: 'Giá bán VND nguyên, không dùng số thực.',
  })
  @IsInt()
  @Min(1)
  @Max(999999999999)
  price!: number;

  @ApiPropertyOptional({
    example: 15,
    default: 0,
    minimum: 0,
    maximum: 100,
    description: 'Phần trăm ưu đãi do nhân viên cấu hình; 0 là không giảm.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @ApiPropertyOptional({
    example: true,
    default: false,
    description: 'Nhãn New do nhân viên gắn thủ công.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isNew?: boolean;

  @ApiPropertyOptional({
    example: true,
    default: false,
    description: 'Nhãn Best Seller do nhân viên gắn thủ công.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isBestSeller?: boolean;

  @ApiPropertyOptional({
    example: 'Mô tả sản phẩm',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    example: 'Chất liệu lụa cao cấp, cổ tròn, tay dài, phom ôm nhẹ.',
    description: 'Nội dung hiển thị trong tab Chi Tiết Sản Phẩm.',
  })
  @IsOptional()
  @IsString()
  productDetails?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['1', '2'],
    description:
      'Tương thích ngược, không gắn ảnh với màu. Dùng images để gắn màu.',
    items: { pattern: POSITIVE_INT32_ID_PATTERN.source },
    deprecated: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(POSITIVE_INT32_ID_PATTERN, { each: true })
  imageFileIds?: string[];

  @ApiPropertyOptional({
    type: [ProductImageDto],
    example: [
      { fileId: '10', colorId: '2' },
      { fileId: '11', colorId: '3' },
    ],
    description:
      'Danh sách ảnh theo thứ tự hiển thị. Mỗi màu gắn tối đa 5 ảnh; không giới hạn tổng số ảnh của sản phẩm.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductImageDto)
  images?: ProductImageDto[];

  @ApiProperty({
    enum: PRODUCT_API_STATUSES,
    example: 'ACTIVE',
    description:
      'STAFF có thể chọn ACTIVE khi tạo để sản phẩm hiển thị ngay trên website.',
  })
  @IsIn(PRODUCT_API_STATUSES)
  status!: ProductApiStatus;
}
