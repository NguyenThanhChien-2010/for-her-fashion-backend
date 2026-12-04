export const KIOT_TEST_ORDER_NOTE =
  'Đơn Test - HKDN | Nhờ các anh/chị không chuyển thành hóa đơn ạ.';

export const KIOT_TOKEN_EXPIRY_SKEW_MS = 60_000;
export const KIOT_MAX_LOG_BODY_LENGTH = 20_000;

export const KIOT_ENDPOINTS = {
  products: '/products',
  customers: '/customers',
  orders: '/orders',
  invoices: '/invoices',
  returns: '/returns',
} as const;
