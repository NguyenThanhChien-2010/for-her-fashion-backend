import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  AccountDetailDto,
  ApiSuccessArrayResponse,
  ApiErrorResponses,
  ApiSuccessResponse,
  UserAddressDto,
} from '../../../common/swagger/api-contract.docs';
import { AuthService } from '../authentication/auth.service';
import { UserAddressesService } from './user-addresses.service';

@ApiTags('M01')
@ApiBearerAuth('BearerAuth')
@Controller('me')
export class MeController {
  constructor(
    private readonly authService: AuthService,
    private readonly userAddresses: UserAddressesService,
  ) {}

  // API: GET /me
  @Get()
  @ApiOperation({
    summary: 'Xem tài khoản hiện tại',
    description: 'Trả thông tin tài khoản và ngày sinh từ hồ sơ thành viên nếu có.',
  })
  @ApiSuccessResponse(200, AccountDetailDto)
  @ApiErrorResponses(401, 403, 429, 500)
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getAccount(String(user.id));
  }

  // API: GET /me/addresses
  @Get('addresses')
  @Roles(UserRole.CUSTOMER)
  @ApiOperation({
    summary: 'Lấy danh sách địa chỉ của tôi',
    description: 'Chỉ trả địa chỉ thuộc tài khoản trong access token hiện tại.',
  })
  @ApiSuccessArrayResponse(200, UserAddressDto)
  @ApiErrorResponses(401, 403, 429, 500)
  listMyAddresses(@CurrentUser() user: AuthenticatedUser) {
    return this.userAddresses.listForUser(user.id);
  }
}
