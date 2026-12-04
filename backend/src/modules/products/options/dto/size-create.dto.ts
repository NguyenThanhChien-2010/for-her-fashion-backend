import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class SizeCreateDto {
  @ApiProperty({
    example: 'L',
    minLength: 1,
    maxLength: 10,
    description: 'Mã size dùng trong biến thể sản phẩm.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(10)
  @Matches(/^[A-Za-z0-9]{1,10}$/)
  code!: string;

  @ApiProperty({ example: 'Large', minLength: 1, maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({
    example: 'L',
    minLength: 1,
    maxLength: 10,
    description: 'Hậu tố được ghép vào SKU do hệ thống sinh.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(10)
  @Matches(/^[A-Za-z0-9]{1,10}$/)
  skuSuffix!: string;
}
