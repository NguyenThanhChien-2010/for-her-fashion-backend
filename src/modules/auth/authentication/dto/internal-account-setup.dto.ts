import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, MaxLength, MinLength } from 'class-validator';
import { StrongPassword } from './password.decorator';

export class InternalAccountSetupDto {
  @ApiProperty({ description: 'Token trong liên kết mời thiết lập tài khoản.', writeOnly: true })
  @IsString()
  @Length(1, 512)
  token!: string;

  @StrongPassword()
  password!: string;

  @ApiProperty({ description: 'Nhập lại mật khẩu mới.', writeOnly: true, minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  passwordConfirmation!: string;
}
