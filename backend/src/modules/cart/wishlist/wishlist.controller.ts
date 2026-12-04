import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { WishlistProductParamsDto, WishlistQueryDto } from './dto/wishlist.dto';
import { WishlistService } from './wishlist.service';

@Controller('me/wishlist')
@Roles(UserRole.CUSTOMER)
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: WishlistQueryDto) {
    return this.wishlist.listForUser(user.id, query.page, query.limit);
  }

  @Put(':productId')
  add(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: WishlistProductParamsDto,
  ) {
    return this.wishlist.add(user.id, Number(params.productId));
  }

  @Delete(':productId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: WishlistProductParamsDto,
  ) {
    return this.wishlist.remove(user.id, Number(params.productId));
  }
}
