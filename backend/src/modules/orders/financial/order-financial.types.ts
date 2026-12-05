import type { PromotionType } from '@prisma/client';

export interface OrderFinancialInputLine {
  variantId: string;
  quantity: number;
  originalUnitPrice: number;
  unitPrice: number;
  discountPercent: number;
  lineTotal: number;
}

export interface OrderFinancialInput {
  items: ReadonlyArray<OrderFinancialInputLine>;

  promotion: {
    promotionType: PromotionType;
    promotionDiscount: number;
    productDiscountAmount: number;
    requiresVerification: boolean;
  };

  subtotal: number;
  merchandiseSubtotal: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
}

export interface OrderFinancialLine {
  variantId: string;
  quantity: number;

  // Original unit price, before all discounts.
  unitPrice: number;

  // Gross line amount.
  lineTotal: number;

  productDiscountAmount: number;
  promotionDiscountAmount: number;

  // Combined line discount.
  discountAmount: number;

  // Merchandise amount after all discounts.
  netAmount: number;
}

export interface OrderFinancialResult {
  items: OrderFinancialLine[];

  subtotal: number;
  merchandiseSubtotal: number;

  productDiscountAmount: number;
  promotionDiscountAmount: number;
  discountAmount: number;

  merchandiseNetAmount: number;
  shippingFee: number;
  totalAmount: number;
}
