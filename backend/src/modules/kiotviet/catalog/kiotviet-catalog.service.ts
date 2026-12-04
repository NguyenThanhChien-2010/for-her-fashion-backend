import { Injectable } from '@nestjs/common';

import { KiotVietClient } from '../client/kiotviet-client.service';
import { KIOT_ENDPOINTS } from '../kiotviet.constants';
import type {
  KiotVietCustomer,
  KiotVietPage,
  KiotVietProduct,
  KiotVietQuery,
} from '../kiotviet.types';

@Injectable()
export class KiotVietCatalogService {
  constructor(private readonly client: KiotVietClient) {}

  listProducts(
    query: KiotVietQuery = {},
  ): Promise<KiotVietPage<KiotVietProduct>> {
    return this.client.get(KIOT_ENDPOINTS.products, {
      includeInventory: true,
      pageSize: 100,
      currentItem: 0,
      ...query,
    });
  }

  async findProductByCode(code: string): Promise<KiotVietProduct | null> {
    const page = await this.listProducts({ code: code.trim(), pageSize: 20 });
    return page.data.find((product) => product.code === code.trim()) ?? null;
  }

  listCustomers(
    query: KiotVietQuery = {},
  ): Promise<KiotVietPage<KiotVietCustomer>> {
    return this.client.get(KIOT_ENDPOINTS.customers, {
      pageSize: 100,
      currentItem: 0,
      ...query,
    });
  }

  listInvoices(query: KiotVietQuery = {}): Promise<KiotVietPage<unknown>> {
    return this.client.get(KIOT_ENDPOINTS.invoices, {
      pageSize: 100,
      currentItem: 0,
      ...query,
    });
  }

  listReturns(query: KiotVietQuery = {}): Promise<KiotVietPage<unknown>> {
    return this.client.get(KIOT_ENDPOINTS.returns, {
      pageSize: 100,
      currentItem: 0,
      ...query,
    });
  }
}
