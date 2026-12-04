export type KiotVietScalar = string | number | boolean;
export type KiotVietQuery = Record<
  string,
  KiotVietScalar | KiotVietScalar[] | null | undefined
>;

export interface KiotVietTokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

export interface KiotVietPage<T> {
  total: number;
  pageSize: number;
  data: T[];
}

export interface KiotVietOrderDetail {
  productId: number;
  productCode: string;
  productName: string;
  quantity: number;
  price: number;
  discount?: number;
  note?: string;
}

export interface KiotVietOrderRequest {
  isApplyVoucher: false;
  purchaseDate: string;
  branchId: number;
  discount: number;
  description: string;
  method: 'Cash' | 'Transfer';
  totalPayment: number;
  makeInvoice: false;
  orderDetails: KiotVietOrderDetail[];
  orderDelivery: {
    price: number;
    receiver: string;
    contactNumber: string;
    address: string;
    locationName: string;
  };
  customer: {
    code: string;
    name: string;
    contactNumber: string;
    address: string;
    email: string;
    comment: string;
  };
}

export interface KiotVietOrderSnapshot {
  id: number;
  code: string;
  branchId: number;
  purchaseDate: string;
  modifiedDate?: string;
  createdDate?: string;
  status: number;
  statusValue: string;
  description?: string;
  total: number;
  totalPayment: number;
  orderDetails?: KiotVietOrderDetail[];
}

export interface KiotVietProduct {
  id: number;
  code: string;
  name: string;
  inventories?: Array<{ branchId: number; onHand: number }>;
}

export interface KiotVietCustomer {
  id: number;
  code: string;
  name: string;
  contactNumber?: string;
  email?: string;
}
