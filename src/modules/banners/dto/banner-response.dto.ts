import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BANNER_POSITIONS, BannerPositionValue } from '../banner.constants';

export class BannerResponseDto {
  @ApiProperty({ example: '123' })
  id!: string;

  @ApiProperty({ example: '10' })
  fileId!: string;

  @ApiProperty({ example: '/uploads/home-hero.jpg' })
  imageUrl!: string;

  @ApiPropertyOptional({ example: 'Vẻ đẹp tự nhiên', nullable: true })
  title!: string | null;

  @ApiPropertyOptional({ example: 'Thời trang dành cho những khoảnh khắc của bạn.', nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ example: 'Khám phá bộ sưu tập', nullable: true })
  buttonText!: string | null;

  @ApiPropertyOptional({ example: '/products?isNew=true', nullable: true })
  linkUrl!: string | null;

  @ApiProperty({ enum: BANNER_POSITIONS, example: 'HOME_HERO' })
  position!: BannerPositionValue;

  @ApiProperty({ example: 0 })
  sortOrder!: number;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({ example: '2026-12-03T08:30:00.000Z', format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ example: '2026-12-03T08:30:00.000Z', format: 'date-time' })
  updatedAt!: string;
}
