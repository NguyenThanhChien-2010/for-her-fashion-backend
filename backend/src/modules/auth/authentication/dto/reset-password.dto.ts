import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { MatchProperty } from '../../../../common/validators/match-property.decorator';
import { StrongPassword } from './password.decorator';

export class ResetPasswordDto {
  @ApiProperty({ description: 'Token đặt lại mật khẩu nhận qua email.', example: 'one-time-token-example', writeOnly: true })
  @IsString()
  @Length(1, 512)
  token!: string;

  @StrongPassword()
  password!: string;

  @ApiProperty({
    description: 'Nhập lại chính xác mật khẩu mới.',
    example: 'MatKhauMoi!2026',
    minLength: 8,
    maxLength: 128,
    writeOnly: true,
  })
  @IsString()
  @Length(8, 128)
  @MatchProperty('password', {
    message: 'Mật khẩu xác nhận không khớp.',
  })
  passwordConfirmation!: string;
}
