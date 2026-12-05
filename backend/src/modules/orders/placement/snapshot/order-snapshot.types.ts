import type { OrderShippingAddress } from '../../shipping/order-shipping-address.rules';

import type {
  PaymentMethod,
  PromotionType,
} from '@prisma/client';

export type OrderCheckoutSource = 'CART' | 'BUY_NOW';

export type OrderMembershipTier =
  | 'UNRANKED'
  | 'LOYAL'
  | 'VIP'
  | 'SUPER_VIP';

export interface OrderSnapshotItem {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  sku: string;

  colorName: string;
  sizeCode: string;

  quantity: number;
  originalUnitPrice: number;
  discountPercent: number;
  unitPrice: number;
  lineTotal: number;
}

export type OrderSnapshotAddress = OrderShippingAddress;

export interface OrderPromotionSnapshot {
  snapshotVersion: 1;
  source: OrderCheckoutSource;

  promotionType: PromotionType;
  promotionPercent: number;
  promotionDiscount: number;

  productDiscountAmount: number;
  merchandiseSubtotal: number;

  requiresVerification: boolean;

  voucherCode: string | null;
  voucherId?: number;
  voucherVersion?: number;

  membershipTier?: OrderMembershipTier;
  membershipPolicyVersion?: number;
  memberProfileId?: number;

  birthdayYear?: number;

  paymentMethod: PaymentMethod;
  address: OrderSnapshotAddress;
}

export interface OrderSnapshotInput {
  source: string;

  itemsSnapshot: unknown;
  promotionSnapshot: unknown;

  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
}

export interface ValidatedOrderSnapshot {
  items: OrderSnapshotItem[];
  promotion: OrderPromotionSnapshot;

  subtotal: number;
  merchandiseSubtotal: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
}
