import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  AdminMembershipHistoryQueryDto,
  MembershipAccountParamsDto,
  MembershipPageDto,
  MembershipPolicyUpdateDto,
} from '../dto/membership.dto';
import { MembershipPolicyService } from '../membership-policy.service';
import type { MembershipPolicyView } from '../membership.rules';
import { MembershipService } from '../membership.service';

function toMembershipPolicyResponse({
  version,
  tiers,
  inactivityDowngradeEnabled,
}: MembershipPolicyView) {
  return { version, tiers, inactivityDowngradeEnabled };
}

@Controller('admin')
@Roles(UserRole.ADMIN, UserRole.STAFF)
export class AdminMembershipController {
  constructor(
    private readonly membership: MembershipService,
    private readonly policies: MembershipPolicyService,
  ) { }

  @Get('memberships/history')
  listHistory(@Query() query: AdminMembershipHistoryQueryDto) {
    return this.membership.listAdminHistory(query);
  }

  @Get('memberships/:accountId/history')
  getAccountHistory(
    @Param() params: MembershipAccountParamsDto,
    @Query() query: MembershipPageDto,
  ) {
    return this.membership.getAccountHistory(Number(params.accountId), query);
  }

  @Get('membership-policy')
  @Roles(UserRole.ADMIN)
  async getPolicy() {
    return toMembershipPolicyResponse(await this.policies.getCurrent());
  }

  @Put('membership-policy')
  @Roles(UserRole.ADMIN)
  async updatePolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: MembershipPolicyUpdateDto,
  ) {
    return toMembershipPolicyResponse(await this.policies.update(user.id, dto));
  }
}
