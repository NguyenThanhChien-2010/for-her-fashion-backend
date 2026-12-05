import { isDeepStrictEqual } from 'node:util';

import { Prisma } from '@prisma/client';

import {
  createM06TestPrismaClient,
} from './m06-test-database.guard';

import type {
  M06BaseFixture,
} from './m06-test-fixture.builder';

import type {
  M06CheckoutFixture,
} from './m06-test-checkout.builder';

export interface M06StateScope {
  readonly fixture: Readonly<M06BaseFixture>;

  readonly checkouts?:
    readonly Readonly<M06CheckoutFixture>[];
}

type StateValue =
  | null
  | boolean
  | number
  | string
  | StateValue[]
  | { [key: string]: StateValue };

function invalidState(
  field: string,
): never {
  throw new Error(
    `Invalid M06 state capture: ${field}.`,
  );
}

function positiveId(
  value: number,
): boolean {
  return (
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647
  );
}

/**
 * Normalize Prisma values for exact comparisons.
 *
 * Decimal and BigInt values remain strings
 * to avoid loss of numerical precision.
 */
export function normalizeM06StateValue(
  value: unknown,
): StateValue {
  if (value === null) {
    return null;
  }

  if (
    typeof value === 'boolean' ||
    typeof value === 'string'
  ) {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return invalidState('non-finite number');
    }

    return value;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      return invalidState('invalid date');
    }

    return value.toISOString();
  }

  if (Prisma.Decimal.isDecimal(value)) {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return (value as unknown[]).map(
      normalizeM06StateValue,
    );
  }

  if (
    typeof value === 'object' &&
    value !== null
  ) {
    const source =
      value as Record<string, unknown>;

    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [
          key,
          normalizeM06StateValue(
            source[key],
          ),
        ]),
    );
  }

  return invalidState(
    'unsupported state value',
  );
}

function validateScope(
  scope: Readonly<M06StateScope>,
): void {
  const fixture = scope.fixture;

  if (
    !/^[A-F0-9]{8}$/.test(fixture.runId) ||
    fixture.marker !==
      `BE04-M06-TEST-${fixture.runId}` ||
    fixture.email !==
      `${fixture.marker.toLowerCase()}@example.invalid`
  ) {
    return invalidState('fixture marker');
  }

  if (
    !positiveId(fixture.userId) ||
    !positiveId(fixture.productId) ||
    fixture.variants.length === 0
  ) {
    return invalidState('fixture identity');
  }

  const variants = new Set<number>();

  for (const variant of fixture.variants) {
    if (
      !positiveId(variant.variantId) ||
      variants.has(variant.variantId) ||
      !variant.sku.startsWith(
        `${fixture.marker}-`,
      )
    ) {
      return invalidState('variant identity');
    }

    variants.add(variant.variantId);
  }

  const seenQuotes = new Set<number>();

  for (const checkout of scope.checkouts ?? []) {
    if (
      checkout.runId !== fixture.runId ||
      checkout.marker !== fixture.marker ||
      checkout.userId !== fixture.userId ||
      !positiveId(checkout.contextId) ||
      !positiveId(checkout.quoteId) ||
      checkout.command.userId !== fixture.userId ||
      checkout.command.input.quoteId !==
        String(checkout.quoteId) ||
      !checkout.command.idempotencyKey.startsWith(
        `M06-${fixture.runId}-`,
      ) ||
      seenQuotes.has(checkout.quoteId)
    ) {
      return invalidState('checkout identity');
    }

    seenQuotes.add(checkout.quoteId);
  }
}

/**
 * Capture the actual persisted state of an M06
 * test fixture.
 *
 * All queries use one consistent transaction.
 * No database writes are performed.
 */
export async function captureM06DatabaseState(
  scope: Readonly<M06StateScope>,
) {
  validateScope(scope);

  const fixture = scope.fixture;

  const prisma =
    await createM06TestPrismaClient();

  try {
    const state = await prisma.$transaction(
      async (tx) => {
        // 1. Verify fixture ownership.

        const customer =
          await tx.user.findUnique({
            where: {
              id: fixture.userId,
            },
            select: {
              id: true,
              email: true,
              fullName: true,
            },
          });

        if (
          !customer ||
          customer.email !== fixture.email ||
          customer.fullName !==
            fixture.customerName
        ) {
          return invalidState('customer ownership');
        }

        const product =
          await tx.product.findUnique({
            where: {
              id: fixture.productId,
            },
            select: {
              id: true,
              baseCode: true,
              name: true,
            },
          });

        if (
          !product ||
          product.baseCode !== fixture.marker ||
          product.name !== fixture.productName
        ) {
          return invalidState('product ownership');
        }

        const variantIds =
          fixture.variants
            .map((variant) => variant.variantId)
            .sort((a, b) => a - b);

        const variants =
          await tx.productVariant.findMany({
            where: {
              id: {
                in: variantIds,
              },
              productId: fixture.productId,
            },
            orderBy: {
              id: 'asc',
            },
            select: {
              id: true,
              sku: true,
            },
          });

        if (
          variants.length !== variantIds.length ||
          variants.some((row) => {
            const expected =
              fixture.variants.find(
                (variant) =>
                  variant.variantId === row.id,
              );

            return (
              !expected ||
              expected.sku !== row.sku
            );
          })
        ) {
          return invalidState('variant ownership');
        }

        // 2. Customer checkout records.

        const checkoutContexts =
          await tx.checkoutContext.findMany({
            where: {
              userId: fixture.userId,
            },
            orderBy: {
              id: 'asc',
            },
          });

        const contextIds =
          checkoutContexts.map(
            (context) => context.id,
          );

        const checkoutQuotes =
          await tx.checkoutQuote.findMany({
            where: {
              contextId: {
                in: contextIds,
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        for (
          const checkout of scope.checkouts ?? []
        ) {
          const found = checkoutQuotes.some(
            (quote) =>
              quote.id === checkout.quoteId &&
              quote.contextId ===
                checkout.contextId,
          );

          if (!found) {
            return invalidState(
              'checkout ownership',
            );
          }
        }

        // 3. Orders belonging to this customer.

        const orders = await tx.order.findMany({
          where: {
            userId: fixture.userId,
          },
          orderBy: {
            id: 'asc',
          },
        });

        const orderIds = orders.map(
          (order) => order.id,
        );

        // Include both customer orders and any
        // order items referencing fixture variants.

        const orderItems =
          await tx.orderItem.findMany({
            where: {
              OR: [
                {
                  orderId: {
                    in: orderIds,
                  },
                },
                {
                  variantId: {
                    in: variantIds,
                  },
                },
              ],
            },
            orderBy: {
              id: 'asc',
            },
          });

        const orderStatusHistory =
          await tx.orderStatusHistory.findMany({
            where: {
              orderId: {
                in: orderIds,
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        // 4. Inventory state and ledger.

        const inventories =
          await tx.inventory.findMany({
            where: {
              variantId: {
                in: variantIds,
              },
            },
            orderBy: {
              variantId: 'asc',
            },
          });

        const inventoryMovements =
          await tx.inventoryMovement.findMany({
            where: {
              variantId: {
                in: variantIds,
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        const pendingInventoryEffects =
          await tx.pendingInventoryEffect.findMany({
            where: {
              variantId: {
                in: variantIds,
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        // 5. Membership and birthday reservations.

        const memberProfiles =
          await tx.memberProfile.findMany({
            where: {
              userId: fixture.userId,
            },
            orderBy: {
              id: 'asc',
            },
          });

        const birthdayUsages =
          await tx.birthdayUsage.findMany({
            where: {
              OR: [
                {
                  profileId: {
                    in: memberProfiles.map(
                      (profile) => profile.id,
                    ),
                  },
                },
                {
                  orderId: {
                    in: orderIds,
                  },
                },
              ],
            },
            orderBy: {
              id: 'asc',
            },
          });

        // 6. Payment-related state.

        const payments =
          await tx.payment.findMany({
            where: {
              orderId: {
                in: orderIds,
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        const paymentSummaries =
          await tx.paymentSummary.findMany({
            where: {
              orderId: {
                in: orderIds,
              },
            },
            orderBy: {
              orderId: 'asc',
            },
          });

        // 7. Outbox state.

        const syncOutbox =
          await tx.syncOutbox.findMany({
            where: {
              orderId: {
                in: orderIds,
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        const eventOutbox =
          await tx.eventOutbox.findMany({
            where: {
              aggregateType: 'Order',

              aggregateId: {
                in: orderIds.map(String),
              },
            },
            orderBy: {
              id: 'asc',
            },
          });

        // EventOutbox has no foreign key to Order.
        // Capture the complete table as well, so
        // orphan events cannot escape comparison.
        //
        // The integration suite must run exclusively
        // on the isolated test database.

        const allEventOutbox =
          await tx.eventOutbox.findMany({
            orderBy: {
              id: 'asc',
            },
          });

        // 8. Idempotency state for this customer.

        const idempotencyKeys =
          await tx.idempotencyKey.findMany({
            where: {
              subjectKey: String(
                fixture.userId,
              ),
              scope: 'orders.create',
            },
            orderBy: {
              id: 'asc',
            },
          });

        return {
          customer,
          product,
          variants,

          checkoutContexts,
          checkoutQuotes,

          orders,
          orderItems,
          orderStatusHistory,

          inventories,
          inventoryMovements,
          pendingInventoryEffects,

          memberProfiles,
          birthdayUsages,

          payments,
          paymentSummaries,

          syncOutbox,
          eventOutbox,
          allEventOutbox,

          idempotencyKeys,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.RepeatableRead,

        timeout: 30_000,
      },
    );

    return {
      runId: fixture.runId,

      marker: fixture.marker,

      counts: {
        checkoutContexts:
          state.checkoutContexts.length,

        checkoutQuotes:
          state.checkoutQuotes.length,

        orders:
          state.orders.length,

        orderItems:
          state.orderItems.length,

        orderStatusHistory:
          state.orderStatusHistory.length,

        inventories:
          state.inventories.length,

        inventoryMovements:
          state.inventoryMovements.length,

        pendingInventoryEffects:
          state.pendingInventoryEffects.length,

        memberProfiles:
          state.memberProfiles.length,

        birthdayUsages:
          state.birthdayUsages.length,

        payments:
          state.payments.length,

        paymentSummaries:
          state.paymentSummaries.length,

        syncOutbox:
          state.syncOutbox.length,

        eventOutbox:
          state.eventOutbox.length,

        allEventOutbox:
          state.allEventOutbox.length,

        idempotencyKeys:
          state.idempotencyKeys.length,
      },

      inventory: state.inventories.map(
        (row) => ({
          variantId: row.variantId,
          quantity: row.quantity,
          version: row.version,
          sourceQuantity: row.sourceQuantity,
          syncStatus: row.syncStatus,
        }),
      ),

      records:
        normalizeM06StateValue(state),
    };
  } finally {
    await prisma.$disconnect();
  }
}

export type M06DatabaseState = Awaited<
  ReturnType<typeof captureM06DatabaseState>
>;

/**
 * Compare the complete captured fixture state.
 *
 * Auto-increment counters are deliberately
 * excluded because MySQL may consume IDs
 * even when a transaction rolls back.
 */
export function assertM06Rollback(
  before: Readonly<M06DatabaseState>,

  after: Readonly<M06DatabaseState>,
): void {
  if (
    before.runId !== after.runId ||
    before.marker !== after.marker
  ) {
    return invalidState(
      'snapshot fixture mismatch',
    );
  }

  if (
    !isDeepStrictEqual(
      before.counts,
      after.counts,
    )
  ) {
    throw new Error(
      'M06 rollback verification failed: record counts changed.',
    );
  }

  if (
    !isDeepStrictEqual(
      before.inventory,
      after.inventory,
    )
  ) {
    throw new Error(
      'M06 rollback verification failed: inventory changed.',
    );
  }

  if (
    !isDeepStrictEqual(
      before.records,
      after.records,
    )
  ) {
    throw new Error(
      'M06 rollback verification failed: persisted records changed.',
    );
  }
}
