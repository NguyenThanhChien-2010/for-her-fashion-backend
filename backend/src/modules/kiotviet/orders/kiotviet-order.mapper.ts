import type { PaymentMethod, PaymentStatus } from '@prisma/client';

import { KIOT_TEST_ORDER_NOTE } from '../kiotviet.constants';
import type { KiotVietOrderRequest } from '../kiotviet.types';

export interface OrderForKiotViet {
  id: number;
  code: string;
  userId: number;
  createdAt: Date;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  total: unknown;
  discountAmount: unknown;
  shippingFee: unknown;
  note: string | null;
  shipName: string;
  shipPhone: string;
  shipEmail: string;
  shipAddress: string;
  shipWard: string | null;
  shipDistrict: string | null;
  shipProvince: string;
  items: Array<{
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: unknown;
    discountAmount: unknown;
    variant: { kiotvietVariantId: string | null };
  }>;
}

export function mapOrderToKiotViet(
  order: OrderForKiotViet,
  branchId: number,
  testMode: boolean,
): KiotVietOrderRequest {
  const missingSku = order.items.find(
    (item) => !item.variant.kiotvietVariantId?.trim(),
  );
  if (missingSku) {
    throw new Error(`SKU ${missingSku.sku} chưa được ánh xạ với KiotViet.`);
  }
  if (order.items.length === 0) {
    throw new Error('Đơn hàng không có dòng sản phẩm để đồng bộ.');
  }

  const address = [
    order.shipAddress,
    order.shipWard,
    order.shipDistrict,
    order.shipProvince,
  ]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(', ');
  const isPaid = order.paymentStatus === 'PAID';

  return {
    isApplyVoucher: false,
    purchaseDate: order.createdAt.toISOString(),
    branchId,
    discount: Number(order.discountAmount),
    description: testMode
      ? KIOT_TEST_ORDER_NOTE
      : order.note?.trim() || `Đơn website ${order.code}`,
    method: order.paymentMethod === 'COD' ? 'Cash' : 'Transfer',
    totalPayment: isPaid ? calculatePaidTotal(order) : 0,
    // M08 only creates an order. Invoicing remains an explicit operation in KiotViet.
    makeInvoice: false,
    orderDetails: order.items.map((item) => ({
      productId: parseKiotVietId(item.variant.kiotvietVariantId!, item.sku),
      productCode: item.sku,
      productName: item.productName,
      quantity: item.quantity,
      price: Number(item.unitPrice),
      // The aggregate discount is sent at order level to avoid applying it twice.
      discount: 0,
      note: order.code,
    })),
    orderDelivery: {
      price: Number(order.shippingFee),
      receiver: order.shipName,
      contactNumber: order.shipPhone,
      address,
      locationName: order.shipProvince,
    },
    customer: {
      code: `WEB-${order.userId}`,
      name: order.shipName,
      contactNumber: order.shipPhone,
      address,
      email: order.shipEmail,
      comment: `Khách hàng website ${order.userId}`,
    },
  };
}

function parseKiotVietId(value: string, sku: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Mã nguồn KiotViet của SKU ${sku} không hợp lệ.`);
  }
  return parsed;
}

function calculatePaidTotal(order: OrderForKiotViet): number {
  return Number(order.total);
}
