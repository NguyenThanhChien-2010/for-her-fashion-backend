import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
} from 'class-validator';

export class AccountQueryDto {
  @ApiPropertyOptional({ description: 'Từ khóa tìm theo họ tên, email hoặc số điện thoại.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ['CUSTOMER', 'STAFF', 'ADMIN'], example: 'CUSTOMER' })
  @IsOptional()
  @IsEnum(['CUSTOMER', 'STAFF', 'ADMIN'])
  role?: 'CUSTOMER' | 'STAFF' | 'ADMIN';

  @ApiPropertyOptional({
    enum: ['PENDING_VERIFICATION', 'ACTIVE', 'LOCKED'],
    description: 'Lọc theo trạng thái tài khoản hiển thị trong API.',
  })
  @IsOptional()
  @IsEnum(['PENDING_VERIFICATION', 'ACTIVE', 'LOCKED'])
  status?: 'PENDING_VERIFICATION' | 'ACTIVE' | 'LOCKED';

  @ApiPropertyOptional({
    description: 'Ngày tạo tài khoản từ, bao gồm cả ngày này theo giờ Việt Nam (UTC+07:00).',
    format: 'date',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  createdFrom?: string;

  @ApiPropertyOptional({
    description: 'Ngày tạo tài khoản đến, bao gồm cả ngày này theo giờ Việt Nam (UTC+07:00).',
    format: 'date',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  createdTo?: string;

  @ApiPropertyOptional({ description: 'Trang bắt đầu từ 1.', default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'Số bản ghi mỗi trang, tối đa 100.', default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AccountRoleUpdateDto {
  @ApiProperty({ description: 'Phiên bản đã đọc của tài khoản.', minimum: 1, example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ enum: ['STAFF', 'ADMIN'], example: 'STAFF' })
  @IsEnum(['STAFF', 'ADMIN'])
  role!: 'STAFF' | 'ADMIN';

  @ApiProperty({ description: 'Lý do thay đổi, lưu lại để audit.', minLength: 1, maxLength: 2000, example: 'Bổ nhiệm theo quyết định nhân sự.' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;
}

export class AccountStatusUpdateDto {
  @ApiProperty({ description: 'Phiên bản đã đọc của tài khoản.', minimum: 1, example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ enum: ['ACTIVE', 'LOCKED'], example: 'LOCKED' })
  @IsEnum(['ACTIVE', 'LOCKED'])
  status!: 'ACTIVE' | 'LOCKED';

  @ApiProperty({ description: 'Lý do khóa/mở, lưu lại để audit.', minLength: 1, maxLength: 2000, example: 'Phát hiện hành vi gian lận.' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;
}

export class InternalAccountCreateDto {
  @ApiProperty({ example: 'Nhân viên For Her', minLength: 1, maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  fullName!: string;

  @ApiProperty({ example: 'khach@example.com', format: 'email' })
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: '0901234567', pattern: String.raw`^\+?[0-9]{9,15}$` })
  @IsString()
  @Matches(/^\+?\d{9,15}$(?![\s\S])/, { message: 'Số điện thoại không đúng định dạng.' })
  phone!: string;

  @ApiProperty({ enum: ['STAFF', 'ADMIN'], example: 'STAFF' })
  @IsEnum(['STAFF', 'ADMIN'])
  role!: 'STAFF' | 'ADMIN';
}
