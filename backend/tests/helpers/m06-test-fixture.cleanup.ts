import { Prisma } from '@prisma/client';

import {
  createM06TestPrismaClient,
  requireM06TestDatabaseUrl,
} from './m06-test-database.guard';

import type {
  M06BaseFixture,
} from './m06-test-fixture.builder';

// Exact incoming FK contract from the isolated M06 audit.
const cleanupParents = [
  'categories', 'checkout_contexts', 'checkout_quotes',
  'color_groups', 'colors', 'files', 'inventories',
  'product_images', 'product_variants', 'products',
  'sizes', 'user_addresses', 'users',
] as const;

type CleanupParent = (typeof cleanupParents)[number];

const cleanupForeignKeys = [
  ['categories', 'id', 'categories', 'parentId', 'SET NULL', 'categories_parentId_fkey', 'CASCADE'],
  ['categories', 'id', 'products', 'categoryId', 'RESTRICT', 'products_categoryId_fkey', 'CASCADE'],
  ['checkout_contexts', 'id', 'checkout_quotes', 'contextId', 'RESTRICT', 'checkout_quotes_contextId_fkey', 'CASCADE'],
  ['checkout_quotes', 'id', 'orders', 'checkoutQuoteId', 'SET NULL', 'orders_checkoutQuoteId_fkey', 'CASCADE'],
  ['color_groups', 'id', 'colors', 'groupId', 'RESTRICT', 'colors_groupId_fkey', 'CASCADE'],
  ['colors', 'id', 'product_images', 'colorId', 'SET NULL', 'product_images_colorId_fkey', 'CASCADE'],
  ['colors', 'id', 'product_variants', 'colorId', 'RESTRICT', 'product_variants_colorId_fkey', 'CASCADE'],
  ['files', 'id', 'banners', 'fileId', 'RESTRICT', 'banners_fileId_fkey', 'CASCADE'],
  ['files', 'id', 'product_images', 'fileId', 'RESTRICT', 'product_images_fileId_fkey', 'CASCADE'],
  ['files', 'id', 'refund_attempts', 'evidenceFileId', 'SET NULL', 'refund_attempts_evidenceFileId_fkey', 'CASCADE'],
  ['files', 'id', 'return_request_images', 'fileId', 'RESTRICT', 'return_request_images_fileId_fkey', 'CASCADE'],
  ['files', 'id', 'review_images', 'fileId', 'RESTRICT', 'review_images_fileId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'buy_now_sessions', 'variantId', 'RESTRICT', 'buy_now_sessions_variantId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'cart_items', 'variantId', 'RESTRICT', 'cart_items_variantId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'inventories', 'variantId', 'CASCADE', 'inventories_variantId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'inventory_adjustments', 'variantId', 'RESTRICT', 'inventory_adjustments_variantId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'inventory_movements', 'variantId', 'RESTRICT', 'inventory_movements_variantId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'order_items', 'variantId', 'RESTRICT', 'order_items_variantId_fkey', 'CASCADE'],
  ['product_variants', 'id', 'pending_inventory_effects', 'variantId', 'RESTRICT', 'pending_inventory_effects_variantId_fkey', 'CASCADE'],
  ['products', 'id', 'product_images', 'productId', 'CASCADE', 'product_images_productId_fkey', 'CASCADE'],
  ['products', 'id', 'product_rating_stats', 'productId', 'CASCADE', 'product_rating_stats_productId_fkey', 'CASCADE'],
  ['products', 'id', 'product_variants', 'productId', 'CASCADE', 'product_variants_productId_fkey', 'CASCADE'],
  ['products', 'id', 'recently_viewed_products', 'productId', 'CASCADE', 'recently_viewed_products_productId_fkey', 'CASCADE'],
  ['products', 'id', 'reviews', 'productId', 'RESTRICT', 'reviews_productId_fkey', 'CASCADE'],
  ['products', 'id', 'wishlist_items', 'productId', 'CASCADE', 'wishlist_items_productId_fkey', 'CASCADE'],
  ['sizes', 'code', 'product_variants', 'sizeCode', 'RESTRICT', 'product_variants_sizeCode_fkey', 'CASCADE'],
  ['sizes', 'code', 'size_chart_rows', 'sizeCode', 'RESTRICT', 'size_chart_rows_sizeCode_fkey', 'CASCADE'],
  ['users', 'id', 'auth_sessions', 'userId', 'CASCADE', 'auth_sessions_userId_fkey', 'CASCADE'],
  ['users', 'id', 'auth_tokens', 'userId', 'CASCADE', 'auth_tokens_userId_fkey', 'CASCADE'],
  ['users', 'id', 'buy_now_sessions', 'userId', 'CASCADE', 'buy_now_sessions_userId_fkey', 'CASCADE'],
  ['users', 'id', 'carts', 'userId', 'CASCADE', 'carts_userId_fkey', 'CASCADE'],
  ['users', 'id', 'checkout_contexts', 'userId', 'RESTRICT', 'checkout_contexts_userId_fkey', 'CASCADE'],
  ['users', 'id', 'loyalty_entries', 'userId', 'SET NULL', 'loyalty_entries_userId_fkey', 'CASCADE'],
  ['users', 'id', 'member_profiles', 'userId', 'SET NULL', 'member_profiles_userId_fkey', 'CASCADE'],
  ['users', 'id', 'orders', 'userId', 'RESTRICT', 'orders_userId_fkey', 'CASCADE'],
  ['users', 'id', 'recently_viewed_products', 'userId', 'CASCADE', 'recently_viewed_products_userId_fkey', 'CASCADE'],
  ['users', 'id', 'return_requests', 'userId', 'RESTRICT', 'return_requests_userId_fkey', 'CASCADE'],
  ['users', 'id', 'reviews', 'userId', 'RESTRICT', 'reviews_userId_fkey', 'CASCADE'],
  ['users', 'id', 'tailoring_requests', 'userId', 'RESTRICT', 'tailoring_requests_userId_fkey', 'CASCADE'],
  ['users', 'id', 'user_addresses', 'userId', 'CASCADE', 'user_addresses_userId_fkey', 'CASCADE'],
  ['users', 'id', 'wishlist_items', 'userId', 'CASCADE', 'wishlist_items_userId_fkey', 'CASCADE'],
] as const;

interface CleanupForeignKeyRow {
  parentTable: string;
  parentColumn: string;
  childTable: string;
  childColumn: string;
  deleteRule: string;
  constraintName: string;
  updateRule: string;
  childSchema: string;
}

async function assertCleanupForeignKeyContract(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const settings = await tx.$queryRaw<
    { databaseName: string; foreignKeyChecks: bigint | number }[]
  >`
    SELECT DATABASE() AS databaseName,
      @@SESSION.foreign_key_checks AS foreignKeyChecks
  `;
  if (
    settings.length !== 1 ||
    settings[0].databaseName !== 'for_her_fashion_m06_test' ||
    Number(settings[0].foreignKeyChecks) !== 1
  ) {
    rejectCleanup('unsafe transaction database or foreign key settings');
  }

  const rows = await tx.$queryRaw<CleanupForeignKeyRow[]>`
    SELECT
      k.REFERENCED_TABLE_NAME AS parentTable,
      k.REFERENCED_COLUMN_NAME AS parentColumn,
      k.TABLE_NAME AS childTable,
      k.COLUMN_NAME AS childColumn,
      r.DELETE_RULE AS deleteRule,
      k.CONSTRAINT_NAME AS constraintName,
      r.UPDATE_RULE AS updateRule,
      k.CONSTRAINT_SCHEMA AS childSchema
    FROM information_schema.KEY_COLUMN_USAGE k
    INNER JOIN information_schema.REFERENTIAL_CONSTRAINTS r
      ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
      AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
      AND r.TABLE_NAME = k.TABLE_NAME
    WHERE k.REFERENCED_TABLE_SCHEMA = DATABASE()
      AND k.REFERENCED_TABLE_NAME IN (${Prisma.join(cleanupParents)})
  `;

  const expected = cleanupForeignKeys
    .map((row) => JSON.stringify(row))
    .sort();
  const actual = rows
    .map((row) => {
      if (row.childSchema !== 'for_her_fashion_m06_test') {
        rejectCleanup('cross-schema foreign key');
      }
      return JSON.stringify([
        row.parentTable,
        row.parentColumn,
        row.childTable,
        row.childColumn,
        row.deleteRule,
        row.constraintName,
        row.updateRule,
      ]);
    })
    .sort();

  if (
    actual.length !== expected.length ||
    actual.some((row, index) => row !== expected[index])
  ) {
    rejectCleanup('foreign key contract changed');
  }
}

/**
 * Immediately before each parent deletion, require zero remaining
 * references. Expected children must already have been explicitly
 * deleted in the same transaction. SQL identifiers are fixed audited
 * constants; fixture identifiers are bound SQL parameters.
 */
async function assertNoCleanupDependents(
  tx: Prisma.TransactionClient,
  parent: CleanupParent,
  ids: readonly (string | number)[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }

  for (const [parentTable, , childTable, childColumn] of cleanupForeignKeys) {
    if (parentTable !== parent) {
      continue;
    }

    const table = Prisma.raw('`' + childTable + '`');
    const column = Prisma.raw('`' + childColumn + '`');
    const rows = await tx.$queryRaw<{ rowCount: bigint | number }[]>(
      Prisma.sql`
        SELECT COUNT(*) AS rowCount
        FROM ${table}
        WHERE ${column} IN (${Prisma.join(ids)})
      `,
    );

    if (rows.length !== 1 || Number(rows[0].rowCount) !== 0) {
      rejectCleanup(`remaining dependency ${childTable}.${childColumn}`);
    }
  }
}

export interface M06BaseCleanupResult {
  readonly runId: string;
  readonly marker: string;
  readonly deleted: Readonly<Record<string, number>>;
  readonly totalDeleted: number;
}

function rejectCleanup(
  reason: string,
): never {
  throw new Error(
    `M06 fixture cleanup blocked: ${reason}.`,
  );
}

function isPositiveId(
  value: number,
): boolean {
  return (
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647
  );
}

function assertUniqueIds(
  ids: readonly number[],
  field: string,
): void {
  if (
    ids.length === 0 ||
    ids.some((id) => !isPositiveId(id)) ||
    new Set(ids).size !== ids.length
  ) {
    rejectCleanup(field);
  }
}

function validateFixture(
  fixture: Readonly<M06BaseFixture>,
): void {
  if (
    !/^[A-F0-9]{8}$/.test(fixture.runId) ||
    fixture.marker !==
      `BE04-M06-TEST-${fixture.runId}` ||
    fixture.email !==
      `${fixture.marker.toLowerCase()}@example.invalid` ||
    fixture.customerName !==
      `${fixture.marker} Customer` ||
    fixture.productName !==
      `${fixture.marker} Product` ||
    fixture.sizeCode !== `T${fixture.runId}` ||
    fixture.variants.length !== 2
  ) {
    rejectCleanup('invalid fixture identity');
  }

  const ids = [
    fixture.userId,
    fixture.addressId,
    fixture.categoryId,
    fixture.colorGroupId,
    fixture.productId,
  ];

  if (ids.some((id) => !isPositiveId(id))) {
    rejectCleanup('invalid fixture identifiers');
  }

  assertUniqueIds(
    fixture.variants.map(
      (variant) => variant.variantId,
    ),
    'variant identifiers',
  );

  assertUniqueIds(
    fixture.variants.map(
      (variant) => variant.colorId,
    ),
    'color identifiers',
  );

  assertUniqueIds(
    fixture.variants.map(
      (variant) => variant.fileId,
    ),
    'file identifiers',
  );

  assertUniqueIds(
    fixture.variants.map(
      (variant) => variant.productImageId,
    ),
    'image identifiers',
  );

  for (const variant of fixture.variants) {
    if (
      !variant.sku.startsWith(
        `${fixture.marker}-`,
      ) ||
      variant.sizeCode !== fixture.sizeCode ||
      !variant.storageKey.startsWith(
        `${fixture.marker.toLowerCase()}/`,
      )
    ) {
      rejectCleanup('invalid variant identity');
    }
  }
}

/**
 * Delete a base fixture and its checkout records.
 *
 * This helper deliberately refuses fixtures
 * that have entered the order lifecycle.
 *
 * All operations are restricted to the verified
 * M06 test database and one transaction.
 *
 * Never use this helper as a general DB cleaner.
 */
export async function cleanupM06BaseFixture(
  fixture: Readonly<M06BaseFixture>,
): Promise<M06BaseCleanupResult> {
  validateFixture(fixture);

  const url = requireM06TestDatabaseUrl();

  if (
    process.env.BE04_M06_ALLOW_TEST_WRITES !==
    'YES'
  ) {
    rejectCleanup('test writes are not authorized');
  }

  if (
    process.env.BE04_M06_ALLOW_TEST_CLEANUP !==
    'YES'
  ) {
    rejectCleanup('test cleanup is not authorized');
  }

  const prisma =
    await createM06TestPrismaClient(url);

  try {
    return await prisma.$transaction(
      async (tx): Promise<M06BaseCleanupResult> => {
        const variantIds =
          fixture.variants.map(
            (variant) => variant.variantId,
          );

        const colorIds =
          fixture.variants.map(
            (variant) => variant.colorId,
          );

        const fileIds =
          fixture.variants.map(
            (variant) => variant.fileId,
          );

        const imageIds =
          fixture.variants.map(
            (variant) => variant.productImageId,
          );

        // 1. Customer ownership.

        const customer =
          await tx.user.findUnique({
            where: {
              id: fixture.userId,
            },
            select: {
              id: true,
              email: true,
              fullName: true,
              role: true,
            },
          });

        if (
          !customer ||
          customer.email !== fixture.email ||
          customer.fullName !==
            fixture.customerName ||
          customer.role !== 'CUSTOMER'
        ) {
          rejectCleanup('customer ownership');
        }

        const addresses =
          await tx.userAddress.findMany({
            where: {
              userId: fixture.userId,
            },
          });

        if (
          addresses.length !== 1 ||
          addresses[0].id !== fixture.addressId ||
          addresses[0].recipientName !==
            fixture.customerName ||
          addresses[0].phone !== fixture.phone
        ) {
          rejectCleanup('address ownership');
        }

        // 2. Category and product ownership.

        const category =
          await tx.category.findUnique({
            where: {
              id: fixture.categoryId,
            },
          });

        if (
          !category ||
          category.name !==
            `${fixture.marker} Category` ||
          category.slug !==
            `${fixture.marker.toLowerCase()}-category`
        ) {
          rejectCleanup('category ownership');
        }

        const products =
          await tx.product.findMany({
            where: {
              categoryId: fixture.categoryId,
            },
          });

        if (
          products.length !== 1 ||
          products[0].id !== fixture.productId ||
          products[0].name !== fixture.productName ||
          products[0].baseCode !== fixture.marker
        ) {
          rejectCleanup('product ownership');
        }

        // 3. Color group and size ownership.

        const colorGroup =
          await tx.colorGroup.findUnique({
            where: {
              id: fixture.colorGroupId,
            },
          });

        if (
          !colorGroup ||
          colorGroup.name !==
            `${fixture.marker} Colors`
        ) {
          rejectCleanup('color group ownership');
        }

        const colors =
          await tx.color.findMany({
            where: {
              groupId: fixture.colorGroupId,
            },
          });

        if (
          colors.length !== colorIds.length ||
          colors.some((color) => {
            const expected =
              fixture.variants.find(
                (variant) =>
                  variant.colorId === color.id,
              );

            return (
              !expected ||
              color.name !== expected.colorName
            );
          })
        ) {
          rejectCleanup('color ownership');
        }

        const size =
          await tx.size.findUnique({
            where: {
              code: fixture.sizeCode,
            },
          });

        if (
          !size ||
          size.name !==
            `${fixture.marker} Size` ||
          size.skuSuffix !== fixture.sizeCode
        ) {
          rejectCleanup('size ownership');
        }

        // 4. Verify all variants, including
        // references to fixture colors and size.

        const variants =
          await tx.productVariant.findMany({
            where: {
              OR: [
                {
                  productId: fixture.productId,
                },
                {
                  colorId: {
                    in: colorIds,
                  },
                },
                {
                  sizeCode: fixture.sizeCode,
                },
              ],
            },
          });

        if (
          variants.length !== variantIds.length ||
          variants.some((variant) => {
            const expected =
              fixture.variants.find(
                (row) =>
                  row.variantId === variant.id,
              );

            return (
              !expected ||
              variant.productId !== fixture.productId ||
              variant.colorId !== expected.colorId ||
              variant.sku !== expected.sku ||
              variant.sizeCode !== fixture.sizeCode
            );
          })
        ) {
          rejectCleanup('variant ownership');
        }

        // 5. File and image ownership.

        const files = await tx.file.findMany({
          where: {
            id: {
              in: fileIds,
            },
          },
        });

        if (
          files.length !== fileIds.length ||
          files.some((file) => {
            const expected =
              fixture.variants.find(
                (variant) =>
                  variant.fileId === file.id,
              );

            return (
              !expected ||
              file.storageKey !==
                expected.storageKey ||
              file.purpose !== 'PRODUCT_IMAGE'
            );
          })
        ) {
          rejectCleanup('file ownership');
        }

        const images =
          await tx.productImage.findMany({
            where: {
              OR: [
                {
                  productId: fixture.productId,
                },
                {
                  colorId: {
                    in: colorIds,
                  },
                },
                {
                  fileId: {
                    in: fileIds,
                  },
                },
              ],
            },
          });

        if (
          images.length !== imageIds.length ||
          images.some((image) => {
            const expected =
              fixture.variants.find(
                (variant) =>
                  variant.productImageId ===
                    image.id,
              );

            return (
              !expected ||
              image.productId !== fixture.productId ||
              image.colorId !== expected.colorId ||
              image.fileId !== expected.fileId
            );
          })
        ) {
          rejectCleanup('product image ownership');
        }

        // 6. Verify inventory remains unchanged.

        const inventories =
          await tx.inventory.findMany({
            where: {
              variantId: {
                in: variantIds,
              },
            },
          });

        if (
          inventories.length !== variantIds.length ||
          inventories.some((inventory) => {
            const expected =
              fixture.variants.find(
                (variant) =>
                  variant.variantId ===
                    inventory.variantId,
              );

            return (
              !expected ||
              inventory.quantity !==
                expected.initialQuantity ||
              inventory.sourceQuantity !==
                expected.initialQuantity ||
              inventory.version !==
                expected.initialInventoryVersion
            );
          })
        ) {
          rejectCleanup('inventory changed');
        }

        // 7. Refuse fixtures with order activity.

        const orderCount =
          await tx.order.count({
            where: {
              userId: fixture.userId,
            },
          });

        const orderItemCount =
          await tx.orderItem.count({
            where: {
              variantId: {
                in: variantIds,
              },
            },
          });

        const movementCount =
          await tx.inventoryMovement.count({
            where: {
              variantId: {
                in: variantIds,
              },
            },
          });

        const pendingEffectCount =
          await tx.pendingInventoryEffect.count({
            where: {
              variantId: {
                in: variantIds,
              },
            },
          });

        const idempotencyCount =
          await tx.idempotencyKey.count({
            where: {
              subjectKey: String(fixture.userId),
            },
          });

        const memberProfileCount =
          await tx.memberProfile.count({
            where: {
              userId: fixture.userId,
            },
          });

        if (
          orderCount !== 0 ||
          orderItemCount !== 0 ||
          movementCount !== 0 ||
          pendingEffectCount !== 0 ||
          idempotencyCount !== 0 ||
          memberProfileCount !== 0
        ) {
          rejectCleanup(
            'order or membership activity detected',
          );
        }

        // 8. Resolve owned checkout records.

        const contexts =
          await tx.checkoutContext.findMany({
            where: {
              userId: fixture.userId,
            },
          });

        const contextIds =
          contexts.map((context) => context.id);

        const quotes =
          await tx.checkoutQuote.findMany({
            where: {
              contextId: {
                in: contextIds,
              },
            },
          });

        const quoteIds =
          quotes.map((quote) => quote.id);

        const linkedOrderCount =
          await tx.order.count({
            where: {
              checkoutQuoteId: {
                in: quoteIds,
              },
            },
          });

        if (linkedOrderCount !== 0) {
          rejectCleanup('checkout linked to order');
        }

        // 9. Delete only the verified rows.
        // Any error rolls back all deletions.

        await assertCleanupForeignKeyContract(tx);

        const deleted: Record<string, number> = {};

        function recordDeletion(
          model: string,
          actual: number,
          expected: number,
        ): void {
          if (actual !== expected) {
            rejectCleanup(
              `${model} deletion count mismatch`,
            );
          }

          deleted[model] = actual;
        }

        await assertNoCleanupDependents(tx, 'checkout_quotes', quoteIds);

        const quotesResult =
          await tx.checkoutQuote.deleteMany({
            where: {
              id: {
                in: quoteIds,
              },
              contextId: {
                in: contextIds,
              },
            },
          });

        recordDeletion(
          'checkoutQuote',
          quotesResult.count,
          quoteIds.length,
        );

        await assertNoCleanupDependents(tx, 'checkout_contexts', contextIds);

        const contextsResult =
          await tx.checkoutContext.deleteMany({
            where: {
              id: {
                in: contextIds,
              },
              userId: fixture.userId,
            },
          });

        recordDeletion(
          'checkoutContext',
          contextsResult.count,
          contextIds.length,
        );

        await assertNoCleanupDependents(tx, 'product_images', imageIds);

        const imagesResult =
          await tx.productImage.deleteMany({
            where: {
              id: {
                in: imageIds,
              },
              productId: fixture.productId,
              fileId: {
                in: fileIds,
              },
            },
          });

        recordDeletion(
          'productImage',
          imagesResult.count,
          imageIds.length,
        );

        await assertNoCleanupDependents(tx, 'inventories', variantIds);

        const inventoryResult =
          await tx.inventory.deleteMany({
            where: {
              variantId: {
                in: variantIds,
              },
            },
          });

        recordDeletion(
          'inventory',
          inventoryResult.count,
          variantIds.length,
        );

        await assertNoCleanupDependents(tx, 'product_variants', variantIds);

        const variantsResult =
          await tx.productVariant.deleteMany({
            where: {
              id: {
                in: variantIds,
              },
              productId: fixture.productId,
            },
          });

        recordDeletion(
          'productVariant',
          variantsResult.count,
          variantIds.length,
        );

        await assertNoCleanupDependents(tx, 'files', fileIds);

        const filesResult =
          await tx.file.deleteMany({
            where: {
              id: {
                in: fileIds,
              },
              storageKey: {
                in: fixture.variants.map(
                  (variant) =>
                    variant.storageKey,
                ),
              },
            },
          });

        recordDeletion(
          'file',
          filesResult.count,
          fileIds.length,
        );

        await assertNoCleanupDependents(tx, 'products', [fixture.productId]);

        const productResult =
          await tx.product.deleteMany({
            where: {
              id: fixture.productId,
              baseCode: fixture.marker,
            },
          });

        recordDeletion(
          'product',
          productResult.count,
          1,
        );

        await assertNoCleanupDependents(tx, 'colors', colorIds);

        const colorsResult =
          await tx.color.deleteMany({
            where: {
              id: {
                in: colorIds,
              },
              groupId: fixture.colorGroupId,
            },
          });

        recordDeletion(
          'color',
          colorsResult.count,
          colorIds.length,
        );

        await assertNoCleanupDependents(tx, 'sizes', [fixture.sizeCode]);

        const sizeResult =
          await tx.size.deleteMany({
            where: {
              code: fixture.sizeCode,
              skuSuffix: fixture.sizeCode,
              name: `${fixture.marker} Size`,
            },
          });

        recordDeletion(
          'size',
          sizeResult.count,
          1,
        );

        await assertNoCleanupDependents(tx, 'color_groups', [fixture.colorGroupId]);

        const colorGroupResult =
          await tx.colorGroup.deleteMany({
            where: {
              id: fixture.colorGroupId,
              name: `${fixture.marker} Colors`,
            },
          });

        recordDeletion(
          'colorGroup',
          colorGroupResult.count,
          1,
        );

        await assertNoCleanupDependents(tx, 'categories', [fixture.categoryId]);

        const categoryResult =
          await tx.category.deleteMany({
            where: {
              id: fixture.categoryId,
              slug:
                `${fixture.marker.toLowerCase()}-category`,
            },
          });

        recordDeletion(
          'category',
          categoryResult.count,
          1,
        );

        await assertNoCleanupDependents(tx, 'user_addresses', [fixture.addressId]);

        const addressResult =
          await tx.userAddress.deleteMany({
            where: {
              id: fixture.addressId,
              userId: fixture.userId,
            },
          });

        recordDeletion(
          'userAddress',
          addressResult.count,
          1,
        );

        await assertNoCleanupDependents(tx, 'users', [fixture.userId]);

        const customerResult =
          await tx.user.deleteMany({
            where: {
              id: fixture.userId,
              email: fixture.email,
              fullName: fixture.customerName,
            },
          });

        recordDeletion(
          'user',
          customerResult.count,
          1,
        );

        return {
          runId: fixture.runId,
          marker: fixture.marker,
          deleted,

          totalDeleted: Object.values(
            deleted,
          ).reduce(
            (total, count) => total + count,
            0,
          ),
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,

        timeout: 30_000,
      },
    );
  } finally {
    await prisma.$disconnect();
  }
}
