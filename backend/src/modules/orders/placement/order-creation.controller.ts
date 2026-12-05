import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { OrderCreateDto } from './dto/order-create.dto';
import { readOrderIdempotencyKey } from './idempotency/order-idempotency.identity';
import { OrderCreationApplicationService } from './order-creation-application.service';

@Controller('orders')
@Roles(UserRole.CUSTOMER)
export class OrderCreationController {
  constructor(private readonly application: OrderCreationApplicationService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') rawKey: unknown,
    @Body() input: OrderCreateDto,
  ) {
    const idempotencyKey = readOrderIdempotencyKey(rawKey);
    return this.application.create({ userId: user.id, idempotencyKey, input });
  }
}
