import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { IdempotencyKey } from '../../../common/decorators/idempotency-key.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  VoucherCreateDto,
  VoucherListQueryDto,
  VoucherParamsDto,
  VoucherPatchDto,
} from './dto/voucher.dto';
import { AdminVouchersService } from './admin-vouchers.service';

@Controller('admin/vouchers')
@Roles(UserRole.ADMIN, UserRole.STAFF)
export class AdminVouchersController {
  constructor(private readonly vouchers: AdminVouchersService) {}

  @Get()
  list(@Query() query: VoucherListQueryDto) {
    return this.vouchers.list(query);
  }

  @Get(':voucherId')
  get(@Param() params: VoucherParamsDto) {
    return this.vouchers.get(Number(params.voucherId));
  }

  @Post()
  @Roles(UserRole.ADMIN)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKey() key: string,
    @Body() dto: VoucherCreateDto,
  ) {
    return this.vouchers.create(user.id, key, dto);
  }

  @Patch(':voucherId')
  @Roles(UserRole.ADMIN)
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: VoucherParamsDto,
    @Body() dto: VoucherPatchDto,
  ) {
    return this.vouchers.update(user.id, Number(params.voucherId), dto);
  }

  @Delete(':voucherId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(UserRole.ADMIN)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: VoucherParamsDto,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    return this.vouchers.remove(user.id, Number(params.voucherId), ifMatch);
  }
}
