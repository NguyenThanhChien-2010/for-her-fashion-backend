import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { AdminMembershipController } from './admin/admin-membership.controller';
import { MembershipBenefitsService } from './membership-benefits.service';
import { MembershipPolicyService } from './membership-policy.service';
import { MembershipRevenueService } from './membership-revenue.service';
import { MembershipController } from './membership.controller';
import { MembershipService } from './membership.service';

@Module({
  imports: [PrismaModule],
  controllers: [MembershipController, AdminMembershipController],
  providers: [
    MembershipService,
    MembershipPolicyService,
    MembershipBenefitsService,
    MembershipRevenueService,
  ],
  exports: [MembershipBenefitsService, MembershipRevenueService],
})
export class MembershipModule { }
