import { Type } from 'class-transformer';
import {
  IsDefined,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod, PromotionType } from '@prisma/client';

import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';

export class CheckoutAddressDto {
  @IsString()
  @Matches(/\S/u)
  recipientName!: string;

  @IsString()
  @Matches(/^\+?[0-9]{9,15}$/)
  phone!: string;

  @IsString()
  @Matches(/\S/u)
  addressLine!: string;
}

export class CheckoutQuoteDto {
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  checkoutContextId!: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  address!: CheckoutAddressDto;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsEnum(PromotionType)
  promotionType!: PromotionType;

  @IsOptional()
  @IsString()
  voucherCode?: string | null;
}
