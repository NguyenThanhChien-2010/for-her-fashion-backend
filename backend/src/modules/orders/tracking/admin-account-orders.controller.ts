import { Controller, Get, Param, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { Roles } from '../../../common/decorators/roles.decorator';
import { AdminAccountOrderParamsDto } from './dto/admin-order-query.dto';
import { CustomerOrderQueryDto } from './dto/customer-order-query.dto';
import { AdminAccountOrderListService } from './admin-account-order-list.service';

@Controller('admin/accounts')
@Roles(UserRole.ADMIN, UserRole.STAFF)
export class AdminAccountOrdersController {
  constructor(
    private readonly listService: AdminAccountOrderListService,
  ) {}

  @Get(':accountId/orders')
  list(
    @Param() params: AdminAccountOrderParamsDto,
    @Query() query: CustomerOrderQueryDto,
  ) {
    return this.listService.list(
      params.accountId,
      query,
    );
  }
}
