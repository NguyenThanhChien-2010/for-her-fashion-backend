import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { MailModule } from '../../common/mail/mail.module';
import { AdminAccountsController } from './admin/admin-accounts.controller';
import { AdminAccountsService } from './admin/admin-accounts.service';
import { AdminAuthController } from './admin/admin-auth.controller';
import { AuthController } from './authentication/auth.controller';
import { AuthService } from './authentication/auth.service';
import { MeController } from './profile/me.controller';
import { UserAddressesService } from './profile/user-addresses.service';
import { AuthEmailListener } from './email/auth-email.listener';
import { JwtRefreshStrategy } from './strategies/jwt-refresh.strategy';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [PassportModule.register({ defaultStrategy: 'jwt' }), JwtModule.register({}), MailModule],
  controllers: [AuthController, MeController, AdminAuthController, AdminAccountsController],
  providers: [
    AuthService,
    AdminAccountsService,
    UserAddressesService,
    AuthEmailListener,
    JwtStrategy,
    JwtRefreshStrategy,
  ],
  exports: [AuthService, AdminAccountsService],
})
export class AuthModule {}
