import { randomBytes } from 'node:crypto';

import {
  Prisma,
  ProductStatus,
  SyncState,
  UserRole,
  UserStatus,
} from '@prisma/client';

import {
  createM06TestPrismaClient,
  requireM06TestDatabaseUrl,
} from './m06-test-database.guard';

export const M06_FIXTURE_PREFIX = 'BE04-M06-TEST';

export interface M06FixtureOptions {
  unitPrice?: number;
  stockQuantity?: number;
  productDiscountPercent?: number;
}

export interface M06FixtureVariant {
  readonly variantId: number;
  readonly colorId: number;
  readonly colorName: string;
  readonly sku: string;
  readonly sizeCode: string;
  readonly fileId: number;
  readonly productImageId: number;
  readonly storageKey: string;
  readonly initialQuantity: number;
  readonly initialInventoryVersion: number;
}

export interface M06BaseFixture {
  readonly runId: string;
  readonly marker: string;
  readonly userId: number;
  readonly customerName: string;
  readonly email: string;
  readonly phone: string;
  readonly addressId: number;
  readonly categoryId: number;
  readonly colorGroupId: number;
  readonly productId: number;
  readonly productName: string;
  readonly sizeCode: string;
  readonly unitPrice: number;
  readonly productDiscountPercent: number;

  readonly variants: readonly M06FixtureVariant[];
}

function invalidFixture(
  field: string,
): never {
  throw new Error(
    `Invalid M06 test fixture: ${field}.`,
  );
}

function validateOptions(
  options: Readonly<M06FixtureOptions>,
) {
  const unitPrice = options.unitPrice ?? 350_000;

  const stockQuantity =
    options.stockQuantity ?? 20;

  const productDiscountPercent =
    options.productDiscountPercent ?? 0;

  if (
    !Number.isSafeInteger(unitPrice) ||
    unitPrice <= 0 ||
    unitPrice > 999_999_999_999
  ) {
    return invalidFixture('unitPrice');
  }

  if (
    !Number.isSafeInteger(stockQuantity) ||
    stockQuantity < 0 ||
    stockQuantity > 2_147_483_647
  ) {
    return invalidFixture('stockQuantity');
  }

  if (
    !Number.isInteger(productDiscountPercent) ||
    productDiscountPercent < 0 ||
    productDiscountPercent > 100
  ) {
    return invalidFixture(
      'productDiscountPercent',
    );
  }

  return {
    unitPrice,
    stockQuantity,
    productDiscountPercent,
  };
}

/**
 * Create isolated synthetic M06 test data.
 *
 * Only the explicitly guarded BE04 test database
 * may be used.
 *
 * All fixture records are created atomically.
 * No existing records are updated or deleted.
 *
 * No KiotViet, MoMo or external requests.
 */
export async function createM06BaseFixture(
  options: Readonly<M06FixtureOptions> = {},
): Promise<M06BaseFixture> {
  const config = validateOptions(options);

  const url = requireM06TestDatabaseUrl();

  // Explicit opt-in for database writes.
  if (
    process.env.BE04_M06_ALLOW_TEST_WRITES !==
    'YES'
  ) {
    return invalidFixture(
      'test writes are not authorized',
    );
  }

  const prisma =
    await createM06TestPrismaClient(url);

  try {
    const runId = randomBytes(4)
      .toString('hex')
      .toUpperCase();

    const marker =
      `${M06_FIXTURE_PREFIX}-${runId}`;

    const customerName =
      `${marker} Customer`;

    const productName =
      `${marker} Product`;

    const email =
      `${marker.toLowerCase()}@example.invalid`;

    const phone = '0900000000';

    const sizeCode = `T${runId}`;

    return await prisma.$transaction(
      async (tx): Promise<M06BaseFixture> => {
        // 1. Customer

        const customer = await tx.user.create({
          data: {
            email,
            fullName: customerName,
            role: UserRole.CUSTOMER,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        });

        // 2. Customer address

        const address = await tx.userAddress.create({
          data: {
            userId: customer.id,
            recipientName: customerName,
            phone,
            addressLine: '12 M06 Test Street',
            isDefault: true,
          },
        });

        // 3. Catalog category

        const category = await tx.category.create({
          data: {
            name: `${marker} Category`,
            slug:
              `${marker.toLowerCase()}-category`,
            isActive: true,
          },
        });

        // 4. Color group

        const colorGroup =
          await tx.colorGroup.create({
            data: {
              name: `${marker} Colors`,
            },
          });

        // 5. Size
        // code and skuSuffix are limited to 10 chars.

        const size = await tx.size.create({
          data: {
            code: sizeCode,
            name: `${marker} Size`,
            skuSuffix: sizeCode,
            isActive: true,
          },
        });

        // 6. Product

        const product = await tx.product.create({
          data: {
            categoryId: category.id,
            name: productName,
            slug:
              `${marker.toLowerCase()}-product`,
            baseCode: marker,
            price: new Prisma.Decimal(
              config.unitPrice,
            ),
            discountPercent:
              config.productDiscountPercent,
            status: ProductStatus.ACTIVE,
          },
        });

        const variants: M06FixtureVariant[] = [];

        const colors = [
          {
            prefix: 'R',
            label: 'Red',
            hex: '#FF0000',
          },
          {
            prefix: 'B',
            label: 'Blue',
            hex: '#0000FF',
          },
        ];

        for (const entry of colors) {
          // 7. Color

          const color = await tx.color.create({
            data: {
              groupId: colorGroup.id,
              name: `${marker} ${entry.label}`,
              hex: entry.hex,
              skuSuffix: `${entry.prefix}${runId}`,
            },
          });

          // 8. Product variant

          const sku =
            `${marker}-${entry.prefix}-${size.code}`;

          const variant =
            await tx.productVariant.create({
              data: {
                productId: product.id,
                colorId: color.id,
                sizeCode: size.code,
                sku,
                price: new Prisma.Decimal(
                  config.unitPrice,
                ),
                isActive: true,
              },
            });

          // 9. Initial inventory

          const inventory =
            await tx.inventory.create({
              data: {
                variantId: variant.id,
                quantity: config.stockQuantity,
                sourceQuantity:
                  config.stockQuantity,
                version: 1,
                syncStatus: SyncState.CONFIRMED,
                lastConfirmedAt: new Date(),
              },
            });

          // 10. Synthetic image metadata.
          // No physical image upload is performed.

          const storageKey =
            `${marker.toLowerCase()}/` +
            `${entry.label.toLowerCase()}.jpg`;

          const file = await tx.file.create({
            data: {
              purpose: 'PRODUCT_IMAGE',
              storageKey,
              originalName:
                `${entry.label.toLowerCase()}.jpg`,
              mimeType: 'image/jpeg',
              sizeBytes: 128,
            },
          });

          // 11. Color-specific product image

          const productImage =
            await tx.productImage.create({
              data: {
                productId: product.id,
                colorId: color.id,
                fileId: file.id,
                sortOrder: 0,
              },
            });

          variants.push({
            variantId: variant.id,
            colorId: color.id,
            colorName: color.name,
            sku: variant.sku,
            sizeCode: size.code,
            fileId: file.id,
            productImageId: productImage.id,
            storageKey: file.storageKey,
            initialQuantity:
              inventory.quantity,
            initialInventoryVersion:
              inventory.version,
          });
        }

        return {
          runId,
          marker,
          userId: customer.id,
          customerName,
          email,
          phone,
          addressId: address.id,
          categoryId: category.id,
          colorGroupId: colorGroup.id,
          productId: product.id,
          productName,
          sizeCode: size.code,
          unitPrice: config.unitPrice,
          productDiscountPercent:
            config.productDiscountPercent,
          variants,
        };
      },
    );
  } finally {
    await prisma.$disconnect();
  }
}
