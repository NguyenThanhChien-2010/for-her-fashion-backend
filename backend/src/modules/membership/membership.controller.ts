import { Controller, Get, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { MembershipPageDto } from './dto/membership.dto';
import { MembershipService } from './membership.service';

@Controller('me/membership')
@Roles(UserRole.CUSTOMER)
export class MembershipController {
  constructor(private readonly membership: MembershipService) { }

  @Get()
  getMine(@CurrentUser() user: AuthenticatedUser) {
    return this.membership.getMine(user.id);
  }

  @Get('history')
  getHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: MembershipPageDto,
  ) {
    return this.membership.getMineHistory(user.id, query);
  }
}
