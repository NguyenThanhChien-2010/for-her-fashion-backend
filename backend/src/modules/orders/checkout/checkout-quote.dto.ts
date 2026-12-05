import { Type } from 'class-transformer';

import {
  IsDefined,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import {
  PaymentMethod,
  PromotionType,
} from '@prisma/client';

import {
  POSITIVE_INT32_ID_PATTERN,
} from '../../../common/validators/positive-int32-id';

import {
  ORDER_SHIPPING_LIMITS,
  ORDER_SHIPPING_PHONE_PATTERN,
} from '../shipping/order-shipping-address.rules';

export class CheckoutAddressDto {
  @IsString()
  @Matches(/\S/u)
  @MaxLength(ORDER_SHIPPING_LIMITS.recipientName)
  recipientName!: string;

  @IsString()
  @Matches(ORDER_SHIPPING_PHONE_PATTERN)
  @MaxLength(ORDER_SHIPPING_LIMITS.phone)
  phone!: string;

  @IsString()
  @Matches(/\S/u)
  @MaxLength(ORDER_SHIPPING_LIMITS.addressLine)
  addressLine!: string;

  @IsDefined()
  @IsString()
  @Matches(/\S/u)
  @MaxLength(ORDER_SHIPPING_LIMITS.province)
  province!: string;

  @IsOptional()
  @IsString()
  @Matches(/\S/u)
  @MaxLength(ORDER_SHIPPING_LIMITS.ward)
  ward?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/\S/u)
  @MaxLength(ORDER_SHIPPING_LIMITS.district)
  district?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/\S/u)
  @MaxLength(ORDER_SHIPPING_LIMITS.postalCode)
  postalCode?: string | null;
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
