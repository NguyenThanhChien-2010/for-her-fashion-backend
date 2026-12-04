import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { MatchProperty } from '../../../../common/validators/match-property.decorator';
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
  @Length(8, 128)
  @MatchProperty('password', {
    message: 'Mật khẩu xác nhận không khớp.',
  })
  passwordConfirmation!: string;
}
