import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { MailModule } from '../../common/mail/mail.module';
import { AdminAccountsController } from './admin-accounts.controller';
import { AdminAccountsService } from './admin-accounts.service';
import { AdminAuthController } from './admin-auth.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MeController } from './me.controller';
import { UserAddressesService } from './user-addresses.service';
import { AuthEmailListener } from './auth-email.listener';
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
