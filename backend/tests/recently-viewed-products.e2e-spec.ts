import { INestApplication } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ProductStatus, SyncState } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';

import { TransformResponseInterceptor } from '../src/common/interceptors/transform-response.interceptor';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { RecentlyViewedProductsController } from '../src/modules/products/recently-viewed/recently-viewed-products.controller';
import { RecentlyViewedProductsService } from '../src/modules/products/recently-viewed/recently-viewed-products.service';
import {
  CatalogTestAuthGuard,
  createCatalogTestApp,
} from './helpers/catalog-e2e.helper';

describe('M02 recently viewed product APIs', () => {
  let app: INestApplication<App>;

  const prismaMock = {
    product: { findFirst: jest.fn() },
    recentlyViewedProduct: {
      upsert: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const product = {
    id: 123,
    name: 'Áo dài Mộc Tâm',
    slug: 'ao-dai-moc-tam',
    baseCode: 'AD10005',
    categoryId: 2,
    price: 350000,
    discountPercent: 15,
    isNew: true,
    isBestSeller: false,
    description: 'Mô tả sản phẩm',
    status: ProductStatus.ACTIVE,
    version: 1,
    images: [
      {
        fileId: 10,
        colorId: 4,
        sortOrder: 0,
        file: { storageKey: 'product-10.jpg' },
      },
      {
        fileId: 11,
        colorId: 4,
        sortOrder: 1,
        file: { storageKey: 'product-11.jpg' },
      },
    ],
    variants: [
      {
        colorId: 4,
        color: { id: 4, name: 'Đỏ', hex: '#C62828' },
        inventory: { quantity: 3, syncStatus: SyncState.CONFIRMED },
      },
    ],
    wishlist: [{ userId: 3 }],
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [RecentlyViewedProductsController],
      providers: [
        RecentlyViewedProductsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: APP_GUARD, useClass: CatalogTestAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_INTERCEPTOR, useClass: TransformResponseInterceptor },
      ],
    }).compile();

    app = await createCatalogTestApp(moduleRef);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.product.findFirst.mockResolvedValue({ id: product.id });
    prismaMock.recentlyViewedProduct.upsert.mockResolvedValue({});
    prismaMock.recentlyViewedProduct.count.mockResolvedValue(1);
    prismaMock.recentlyViewedProduct.findMany.mockResolvedValue([
      { viewedAt: new Date('2026-12-01T10:00:00.000Z'), product },
    ]);
  });

  it('records an active product for the signed-in customer', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/me/recently-viewed')
      .set('Authorization', 'Bearer test-customer')
      .send({ productId: '123' })
      .expect(200);

    expect(response.body.data).toMatchObject({
      status: 'COMPLETED',
    });
    expect(prismaMock.recentlyViewedProduct.upsert).toHaveBeenCalledWith({
      where: { userId_productId: { userId: 3, productId: 123 } },
      create: { userId: 3, productId: 123 },
      update: { viewedAt: expect.any(Date) },
    });
  });

  it('rejects staff and does not write history', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/me/recently-viewed')
      .set('Authorization', 'Bearer test-staff')
      .send({ productId: '123' })
      .expect(403);

    expect(prismaMock.recentlyViewedProduct.upsert).not.toHaveBeenCalled();
  });

  it('does not record a hidden product', async () => {
    prismaMock.product.findFirst.mockResolvedValue(null);

    await request(app.getHttpServer())
      .post('/api/v1/me/recently-viewed')
      .set('Authorization', 'Bearer test-customer')
      .send({ productId: '123' })
      .expect(404);

    expect(prismaMock.recentlyViewedProduct.upsert).not.toHaveBeenCalled();
  });

  it('returns the customer history with product image-color mapping', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/me/recently-viewed?page=1&limit=4')
      .set('Authorization', 'Bearer test-customer')
      .expect(200);

    expect(response.body.data).toMatchObject({
      items: [
        {
          id: '123',
          imageFileIds: ['10', '11'],
          isWishlisted: true,
          availability: 'AVAILABLE',
          images: [
            {
              fileId: '10',
              colorId: '4',
              sortOrder: 0,
              url: '/uploads/product-10.jpg',
            },
            {
              fileId: '11',
              colorId: '4',
              sortOrder: 1,
              url: '/uploads/product-11.jpg',
            },
          ],
          colors: [
            {
              id: '4',
              name: 'Đỏ',
              hex: '#C62828',
              available: true,
            },
          ],
          viewedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      pagination: { page: 1, limit: 4, total: 1 },
    });
    expect(prismaMock.recentlyViewedProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 3,
          product: { is: { status: ProductStatus.ACTIVE } },
        },
        take: 4,
      }),
    );
  });

  it('rejects unsupported query parameters', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/me/recently-viewed?limit=101')
      .set('Authorization', 'Bearer test-customer')
      .expect(400);
  });
});
