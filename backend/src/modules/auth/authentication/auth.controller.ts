import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import {
  ApiErrorResponses,
  ApiNoContentResponse,
  ApiSuccessResponse,
  ActionResultDto,
  AuthTokensDto,
} from '../../../common/swagger/api-contract.docs';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { EmailRequestDto } from './dto/email-request.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { TokenDto } from './dto/token.dto';
import { InternalAccountSetupDto } from './dto/internal-account-setup.dto';

@ApiTags('M01')
@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  // API: POST /auth/register
  @Post('auth/register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Đăng ký tài khoản khách hàng',
    description:
      'Nhận họ tên, email, số điện thoại và ngày sinh; lưu ngày sinh vào hồ sơ thành viên. ' +
      'Tạo tài khoản chờ xác thực (emailVerifiedAt null), phát mã xác thực hạn 24 giờ và băm Argon2id mật khẩu.',
  })
  @ApiSuccessResponse(201, ActionResultDto)
  @ApiErrorResponses(400, 409, 422, 429, 500)
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  // API: POST /auth/email-verifications/confirm
  @Post('auth/email-verifications/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Xác thực email',
    description:
      'Kích hoạt tài khoản và tiêu thụ mã xác thực trong cùng một giao dịch; không tự đăng nhập.',
  })
  @ApiSuccessResponse(200, ActionResultDto)
  @ApiErrorResponses(400, 422, 429, 500)
  confirmEmail(@Body() dto: TokenDto) {
    return this.authService.confirmEmail(dto.token);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  // API: POST /auth/email-verifications/resend
  @Post('auth/email-verifications/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Gửi lại email xác thực',
    description:
      'Luôn trả thông báo chung để không tiết lộ email có tồn tại; mã mới vô hiệu mã cũ nếu tài khoản đủ điều kiện.',
  })
  @ApiSuccessResponse(202, ActionResultDto, 'Đã tiếp nhận yêu cầu gửi lại email xác thực.')
  @ApiErrorResponses(400, 422, 429, 500)
  resendEmailVerification(@Body() dto: EmailRequestDto) {
    return this.authService.resendEmailVerification(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  // API: POST /auth/login
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đăng nhập dùng chung',
    description:
      'Khách hàng, STAFF và ADMIN dùng cùng endpoint. Trả role trong account để frontend điều hướng; quyền truy cập API vẫn do role guard kiểm tra.',
  })
  @ApiSuccessResponse(200, AuthTokensDto)
  @ApiErrorResponses(400, 401, 403, 422, 429, 500)
  login(@Body() dto: LoginDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    return this.authService.login(
      dto,
      typeof userAgent === 'string' ? userAgent : undefined,
      req.ip,
    );
  }

  @Public()
  // API: POST /auth/refresh
  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard('jwt-refresh'))
  @ApiOperation({
    summary: 'Làm mới phiên',
    description:
      'Xoay refresh token: kiểm tra chữ ký, session id, trạng thái thu hồi/tài khoản khóa; phát hiện tái sử dụng sẽ thu hồi toàn bộ phiên.',
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiSuccessResponse(200, AuthTokensDto)
  @ApiErrorResponses(400, 401, 403, 422, 429, 500)
  refresh(
    @Req() req: Request & { user: { sub: string; tokenId: string; refreshToken: string } },
  ) {
    return this.authService.refreshTokens(
      req.user.sub,
      req.user.refreshToken,
      req.user.tokenId,
    );
  }

  // API: POST /auth/logout
  @Post('auth/logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('BearerAuth')
  @ApiOperation({
    summary: 'Đăng xuất và thu hồi phiên',
    description: 'Thu hồi AuthSession của phiên hiện tại. Trả 204, không có body.',
  })
  @ApiNoContentResponse()
  @ApiErrorResponses(401, 403, 429, 500)
  async logout(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.authService.logout(String(user.id), user.sessionId);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  // API: POST /auth/password/forgot
  @Post('auth/password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Yêu cầu đặt lại mật khẩu',
    description:
      'Luôn trả thông báo chung; mã một lần hạn 30 phút. Không tiết lộ email có tồn tại.',
  })
  @ApiSuccessResponse(202, ActionResultDto, 'Đã tiếp nhận yêu cầu đặt lại mật khẩu.')
  @ApiErrorResponses(400, 422, 429, 500)
  forgotPassword(@Body() dto: EmailRequestDto) {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  // API: POST /auth/password/reset
  @Post('auth/password/reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đặt mật khẩu mới',
    description:
      'Đổi mật khẩu, tiêu thụ mã và thu hồi toàn bộ phiên cũ trong cùng giao dịch; không tự đăng nhập.',
  })
  @ApiSuccessResponse(200, ActionResultDto)
  @ApiErrorResponses(400, 422, 429, 500)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('auth/internal-accounts/accept-invitation')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Thiết lập mật khẩu tài khoản nội bộ',
    description:
      'Dùng liên kết mời một lần trong 24 giờ để đặt mật khẩu, xác thực email nội bộ và hoàn tất kích hoạt. Không tự đăng nhập.',
  })
  @ApiSuccessResponse(200, ActionResultDto)
  @ApiErrorResponses(400, 422, 429, 500)
  completeInternalAccountSetup(@Body() dto: InternalAccountSetupDto) {
    return this.authService.completeInternalAccountSetup(dto);
  }
}
