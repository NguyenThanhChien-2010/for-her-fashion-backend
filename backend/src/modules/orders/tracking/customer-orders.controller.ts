
import { Controller, Get, Param, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';

import {
  CustomerOrderParamsDto,
  CustomerOrderQueryDto,
} from './dto/customer-order-query.dto';

import { CustomerOrderListService } from './customer-order-list.service';
import { CustomerOrderDetailService } from './customer-order-detail.service';
import { CustomerOrderHistoryService } from './customer-order-history.service';

@Controller('me/orders')
@Roles(UserRole.CUSTOMER)
export class CustomerOrdersController {
  constructor(
    private readonly listService: CustomerOrderListService,
    private readonly detailService: CustomerOrderDetailService,
    private readonly historyService: CustomerOrderHistoryService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: CustomerOrderQueryDto,
  ) {
    return this.listService.list(user.id, query);
  }

  @Get(':orderId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: CustomerOrderParamsDto,
  ) {
    return this.detailService.detail(user.id, params.orderId);
  }

  @Get(':orderId/history')
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: CustomerOrderParamsDto,
    @Query() query: CustomerOrderQueryDto,
  ) {
    return this.historyService.history(
      user.id,
      params.orderId,
      query,
    );
  }
}
