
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

import {
  PRODUCT_API_STATUSES,
  ProductApiStatus,
} from './product-create.dto';
import { ProductImageDto } from './product-image.dto';

export class ProductPatchDto {
  @ApiProperty({
    example: 1,
    minimum: 1,
    description: 'Phiên bản hiện tại của sản phẩm.',
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({
    example: 'Áo dài Mộc Tâm mới',
    maxLength: 255,
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({
    example: 'ao-dai-moc-tam-moi',
    maxLength: 255,
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  slug?: string;

  @ApiPropertyOptional({
    example: 'AD10005',
    maxLength: 40,
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  baseCode?: string;

  @ApiPropertyOptional({
    example: '2',
    description: 'ID danh mục dạng chuỗi Int32 dương.',
    pattern: POSITIVE_INT32_ID_PATTERN.source,
  })
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  categoryId?: string;

  @ApiPropertyOptional({
    example: 450000,
    minimum: 1,
    maximum: 999999999999,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999999999999)
  price?: number;

  @ApiPropertyOptional({
    example: 15,
    minimum: 0,
    maximum: 100,
    description: '0 là không áp dụng ưu đãi.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Nhân viên có thể gắn hoặc bỏ nhãn New.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isNew?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Nhân viên có thể gắn hoặc bỏ nhãn Best Seller.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isBestSeller?: boolean;

  @ApiPropertyOptional({
    example: 'Mô tả sản phẩm được cập nhật.',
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
    example: ['1', '3'],
    items: { pattern: POSITIVE_INT32_ID_PATTERN.source },
    description:
      'Tương thích ngược, thay danh sách ảnh nhưng không gắn ảnh với màu. Không gửi cùng images.',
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
      'Thay toàn bộ danh sách ảnh theo thứ tự hiển thị. Mỗi màu gắn tối đa 5 ảnh; không giới hạn tổng số ảnh của sản phẩm.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductImageDto)
  images?: ProductImageDto[];

  @ApiPropertyOptional({
    enum: PRODUCT_API_STATUSES,
    example: 'HIDDEN',
    description:
      'STAFF được chuyển sang HIDDEN hoặc DISCONTINUED; chỉ ADMIN được kích hoạt lại.',
  })
  @IsOptional()
  @IsIn(PRODUCT_API_STATUSES)
  status?: ProductApiStatus;
}
