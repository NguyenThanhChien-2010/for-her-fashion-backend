import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CartService } from './cart.service';
import { CartAddDto } from './dto/cart-add.dto';
import {
  CartDeleteDto,
  CartItemParamsDto,
  CartQuantityDto,
  CartSelectionDto,
} from './dto/cart-mutation.dto';

@Controller('me/cart')
@Roles(UserRole.CUSTOMER)
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  getCart(@CurrentUser() user: AuthenticatedUser) {
    return this.cart.getForUser(user.id);
  }

  @Post('items')
  @HttpCode(HttpStatus.OK)
  addItem(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKey() key: string,
    @Body() body: CartAddDto,
  ) {
    return this.cart.addItem(user.id, key, body);
  }

  @Patch('items/:itemId')
  updateQuantity(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: CartItemParamsDto,
    @Body() body: CartQuantityDto,
  ) {
    return this.cart.updateQuantity(user.id, Number(params.itemId), body);
  }

  @Put('selection')
  updateSelection(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CartSelectionDto,
  ) {
    return this.cart.updateSelection(user.id, body);
  }

  @Post('items/bulk-delete')
  @HttpCode(HttpStatus.OK)
  bulkDelete(
    @CurrentUser() user: AuthenticatedUser,
    @IdempotencyKey() key: string,
    @Body() body: CartDeleteDto,
  ) {
    return this.cart.bulkDelete(user.id, key, body);
  }
}
