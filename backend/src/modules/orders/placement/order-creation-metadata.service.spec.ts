import { InternalServerErrorException } from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  productImagesQuery,
} from '../../products/product-image.mapper';

import {
  OrderCreationMetadataService,
} from './order-creation-metadata.service';

import type {
  PersistedOrder,
} from '../persistence/order-persistence.service';

describe('OrderCreationMetadataService', () => {
  interface ImageFixture {
    fileId: number;
    colorId: number | null;
    sortOrder: number;
    file: {
      storageKey: string;
    } | null;
  }

  function image(
    fileId: number,
    colorId: number | null,
    storageKey: string,
    sortOrder = 0,
  ): ImageFixture {
    return {
      fileId,
      colorId,
      sortOrder,
      file: {
        storageKey,
      },
    };
  }

  function variant(
    id = 301,
    colorId = 10,
    images: ImageFixture[] = [
      image(401, 10, 'product-red.jpg'),
    ],
  ) {
    return {
      id,
      colorId,
      product: {
        images,
      },
    };
  }

  function setup() {
    const order = {
      id: 101,
      userId: 7,
      items: [
        {
          id: 201,
          orderId: 101,
          variantId: 301,
        },
      ],
    } as unknown as PersistedOrder;

    const customer = {
      id: 7,
      fullName: 'Test Customer',
    };

    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue(customer),
      },
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          variant(),
        ]),
      },
    };

    const client =
      tx as unknown as Prisma.TransactionClient;

    const service = new OrderCreationMetadataService();

    return {
      service,
      tx,
      client,
      order,
      customer,
    };
  }

  it('META-01 resolves the order customer name', async () => {
    const s = setup();

    const result = await s.service.resolve(
      s.client,
      s.order,
    );

    expect(result.customerName).toBe('Test Customer');

    expect(s.tx.user.findUnique).toHaveBeenCalledTimes(1);

    expect(s.tx.user.findUnique).toHaveBeenCalledWith({
      where: {
        id: 7,
      },
      select: {
        id: true,
        fullName: true,
      },
    });

    expect(result.imagesByVariantId.get(301)).toEqual({
      fileId: '401',
      url: '/uploads/product-red.jpg',
    });
  });

  it('META-02 prefers the exact variant color', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301, 10, [
        image(402, null, 'general.jpg', 0),
        image(403, 20, 'blue.jpg', 1),
        image(401, 10, 'red.jpg', 2),
      ]),
    ]);

    const result = await s.service.resolve(
      s.client,
      s.order,
    );

    expect(result.imagesByVariantId.get(301)).toEqual({
      fileId: '401',
      url: '/uploads/red.jpg',
    });
  });

  it('META-03 falls back to a general product image', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301, 10, [
        image(403, 20, 'blue.jpg'),
        image(402, null, 'general.jpg', 1),
      ]),
    ]);

    const result = await s.service.resolve(
      s.client,
      s.order,
    );

    expect(result.imagesByVariantId.get(301)).toEqual({
      fileId: '402',
      url: '/uploads/general.jpg',
    });
  });

  it('META-04 rejects images belonging only to another color', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301, 10, [
        image(403, 20, 'blue.jpg'),
      ]),
    ]);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('variant.image');
  });

  it('META-05 preserves the M02 image ordering contract', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301, 10, [
        image(401, 10, 'first.jpg', 0),
        image(402, 10, 'second.jpg', 1),
      ]),
    ]);

    const result = await s.service.resolve(
      s.client,
      s.order,
    );

    expect(result.imagesByVariantId.get(301)).toEqual({
      fileId: '401',
      url: '/uploads/first.jpg',
    });

    expect(s.tx.productVariant.findMany).toHaveBeenCalledWith({
      where: {
        id: {
          in: [301],
        },
      },
      select: {
        id: true,
        colorId: true,
        product: {
          select: {
            images: productImagesQuery,
          },
        },
      },
    });

    expect(productImagesQuery.orderBy).toEqual([
      {
        sortOrder: 'asc',
      },
      {
        id: 'asc',
      },
    ]);
  });

  it('META-06 resolves multiple variants in a single batch', async () => {
    const s = setup();

    s.order.items.push({
      ...s.order.items[0],
      id: 202,
      variantId: 302,
    });

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(302, 20, [
        image(402, 20, 'blue.jpg'),
      ]),
      variant(301, 10, [
        image(401, 10, 'red.jpg'),
      ]),
    ]);

    const result = await s.service.resolve(
      s.client,
      s.order,
    );

    expect(s.tx.user.findUnique).toHaveBeenCalledTimes(1);

    expect(s.tx.productVariant.findMany)
      .toHaveBeenCalledTimes(1);

    expect(s.tx.productVariant.findMany).toHaveBeenCalledWith({
      where: {
        id: {
          in: [301, 302],
        },
      },
      select: {
        id: true,
        colorId: true,
        product: {
          select: {
            images: productImagesQuery,
          },
        },
      },
    });

    expect(result.imagesByVariantId.size).toBe(2);

    expect(result.imagesByVariantId.get(301)).toEqual({
      fileId: '401',
      url: '/uploads/red.jpg',
    });

    expect(result.imagesByVariantId.get(302)).toEqual({
      fileId: '402',
      url: '/uploads/blue.jpg',
    });
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    2_147_483_648,
  ])(
    'META-07 rejects invalid order ID %s',
    async (id) => {
      const s = setup();

      s.order.id = id;

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );

      expect(s.tx.user.findUnique)
        .not.toHaveBeenCalled();

      expect(s.tx.productVariant.findMany)
        .not.toHaveBeenCalled();
    },
  );

  it.each([
    0,
    -1,
    1.5,
    NaN,
    2_147_483_648,
  ])(
    'META-08 rejects invalid customer ID %s',
    async (id) => {
      const s = setup();

      s.order.userId = id;

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toThrow('metadata: order');

      expect(s.tx.user.findUnique)
        .not.toHaveBeenCalled();
    },
  );

  it('META-09 rejects an empty order', async () => {
    const s = setup();

    s.order.items = [];

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('metadata: order');

    expect(s.tx.user.findUnique)
      .not.toHaveBeenCalled();
  });

  it('META-10 rejects an item from another order', async () => {
    const s = setup();

    s.order.items[0].orderId = 999;

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('items.variantId');

    expect(s.tx.user.findUnique)
      .not.toHaveBeenCalled();
  });

  it('META-11 rejects duplicate order variants', async () => {
    const s = setup();

    s.order.items.push({
      ...s.order.items[0],
      id: 202,
    });

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('items.variantId');

    expect(s.tx.productVariant.findMany)
      .not.toHaveBeenCalled();
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    2_147_483_648,
  ])(
    'META-12 rejects invalid variant ID %s',
    async (id) => {
      const s = setup();

      s.order.items[0].variantId = id;

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toThrow('items.variantId');

      expect(s.tx.user.findUnique)
        .not.toHaveBeenCalled();
    },
  );

  it('META-13 rejects a missing customer', async () => {
    const s = setup();

    s.tx.user.findUnique.mockResolvedValueOnce(null);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('metadata: customer');

    expect(s.tx.productVariant.findMany)
      .not.toHaveBeenCalled();
  });

  it('META-14 rejects an unexpected customer identity', async () => {
    const s = setup();

    s.tx.user.findUnique.mockResolvedValueOnce({
      id: 999,
      fullName: 'Other Customer',
    });

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('metadata: customer');
  });

  it.each([
    '',
    ' ',
    null,
    undefined,
    123,
  ])(
    'META-15 rejects invalid customer name %s',
    async (fullName) => {
      const s = setup();

      s.tx.user.findUnique.mockResolvedValueOnce({
        id: 7,
        fullName,
      });

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toThrow('metadata: customer');

      expect(s.tx.productVariant.findMany)
        .not.toHaveBeenCalled();
    },
  );

  it('META-16 rejects missing variants', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([]);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('metadata: variants');
  });

  it('META-17 rejects an unexpected variant identity', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(999),
    ]);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('variant.identity');
  });

  it('META-18 rejects duplicate returned variants', async () => {
    const s = setup();

    s.order.items.push({
      ...s.order.items[0],
      id: 202,
      variantId: 302,
    });

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301),
      variant(301),
    ]);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('variant.identity');
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    2_147_483_648,
  ])(
    'META-19 rejects invalid color ID %s',
    async (colorId) => {
      const s = setup();

      s.tx.productVariant.findMany.mockResolvedValueOnce([
        variant(301, colorId),
      ]);

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toThrow('variant.identity');
    },
  );

  it('META-20 rejects a product without images', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301, 10, []),
    ]);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('variant.image');
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    2_147_483_648,
  ])(
    'META-21 rejects invalid image file ID %s',
    async (fileId) => {
      const s = setup();

      s.tx.productVariant.findMany.mockResolvedValueOnce([
        variant(301, 10, [
          image(fileId, 10, 'red.jpg'),
        ]),
      ]);

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toThrow('variant.image.file');
    },
  );

  it('META-22 rejects a missing image file', async () => {
    const s = setup();

    s.tx.productVariant.findMany.mockResolvedValueOnce([
      variant(301, 10, [
        {
          ...image(401, 10, 'red.jpg'),
          file: null,
        },
      ]),
    ]);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toThrow('variant.image.file');
  });

  it.each([
    '',
    ' ',
    null,
    undefined,
    123,
  ])(
    'META-23 rejects invalid storage key %s',
    async (storageKey) => {
      const s = setup();

      s.tx.productVariant.findMany.mockResolvedValueOnce([
        {
          id: 301,
          colorId: 10,
          product: {
            images: [
              {
                fileId: 401,
                colorId: 10,
                sortOrder: 0,
                file: {
                  storageKey,
                },
              },
            ],
          },
        },
      ]);

      await expect(
        s.service.resolve(s.client, s.order),
      ).rejects.toThrow('variant.image.file');
    },
  );

  it('META-24 propagates customer query errors', async () => {
    const s = setup();

    const error = new Error('Customer query failure');

    s.tx.user.findUnique.mockRejectedValueOnce(error);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toBe(error);

    expect(s.tx.productVariant.findMany)
      .not.toHaveBeenCalled();
  });

  it('META-25 propagates variant query errors', async () => {
    const s = setup();

    const error = new Error('Variant query failure');

    s.tx.productVariant.findMany
      .mockRejectedValueOnce(error);

    await expect(
      s.service.resolve(s.client, s.order),
    ).rejects.toBe(error);
  });

  it('META-26 does not mutate source data', async () => {
    const s = setup();

    const variants = [
      variant(),
    ];

    s.tx.productVariant.findMany
      .mockResolvedValueOnce(variants);

    const before = JSON.stringify({
      order: s.order,
      customer: s.customer,
      variants,
    });

    await s.service.resolve(
      s.client,
      s.order,
    );

    expect(JSON.stringify({
      order: s.order,
      customer: s.customer,
      variants,
    })).toBe(before);
  });
});
