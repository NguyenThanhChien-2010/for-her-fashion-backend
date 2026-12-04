import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { IdempotencyKey } from '../../../common/decorators/idempotency-key.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { apiErrorPayload, ErrorCode } from '../../../common/errors/api-error';
import { CartAddDto } from '../dto/cart-add.dto';
import { CheckoutContextService } from './checkout-context.service';

@Controller('checkout')
@Roles(UserRole.CUSTOMER)
export class CheckoutContextController {
  constructor(private readonly checkout: CheckoutContextService) {}

  @Post('cart-contexts')
  createFromCart(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKey() key: string,
    @Body() body: Record<string, unknown> | undefined,
  ) {
    if (body && (Array.isArray(body) || Object.keys(body).length > 0)) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.VALIDATION_ERROR,
          'Yêu cầu tạo phiên thanh toán từ giỏ không nhận dữ liệu trong body.',
        ),
      );
    }
    return this.checkout.createFromCart(user.id, key);
  }

  @Post('buy-now-contexts')
  createBuyNow(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKey() key: string,
    @Body() body: CartAddDto,
  ) {
    return this.checkout.createBuyNow(user.id, key, body);
  }
}
