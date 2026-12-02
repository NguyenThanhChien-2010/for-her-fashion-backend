import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import { MatchProperty } from '../../../../common/validators/match-property.decorator';
import { StrongPassword } from './password.decorator';

export class RegisterDto {
  @ApiProperty({ example: 'Nguyễn An', minLength: 1, maxLength: 100 })
  @IsString()
  @Length(1, 100)
  fullName!: string;

  @ApiProperty({ example: 'khach@example.com', format: 'email' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: '0901234567', pattern: String.raw`^\+?[0-9]{9,15}$` })
  @IsString()
  @Matches(/^\+?\d{9,15}$/, { message: 'Số điện thoại không đúng định dạng.' })
  phone!: string;

  @ApiProperty({ example: '1998-06-15', format: 'date', description: 'Ngày sinh theo định dạng YYYY-MM-DD.' })
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày sinh phải có định dạng YYYY-MM-DD.' })
  dateOfBirth!: string;

  @StrongPassword()
  password!: string;

  @ApiProperty({ example: 'StrongPass@123', minLength: 8, maxLength: 128, writeOnly: true })
  @IsString()
  @Length(8, 128)
  @MatchProperty('password', { message: 'Mật khẩu xác nhận không khớp.' })
  passwordConfirmation!: string;
}
