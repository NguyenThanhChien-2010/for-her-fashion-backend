import { randomUUID } from 'node:crypto';

import {
  PaymentMethod,
  Prisma,
  PromotionType,
  ProductStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';

import type {
  CheckoutQuoteService,
} from '../../src/modules/orders/checkout/checkout-quote.service';

import type {
  CheckoutQuoteDto,
} from '../../src/modules/orders/checkout/checkout-quote.dto';

import type {
  OrderPlacementCommand,
} from '../../src/modules/orders/placement/order-placement.types';

import {
  createM06TestPrismaClient,
  requireM06TestDatabaseUrl,
} from './m06-test-database.guard';

import type {
  M06BaseFixture,
} from './m06-test-fixture.builder';

export type M06CheckoutSource =
  | 'BUY_NOW'
  | 'CART';

export interface M06CheckoutLine {
  readonly variantId: number;
  readonly quantity: number;
}

export interface M06CheckoutOptions {
  readonly source?: M06CheckoutSource;
  readonly paymentMethod?: PaymentMethod;
  readonly lines?: readonly M06CheckoutLine[];
  readonly ttlSeconds?: number;
}

export interface M06CheckoutFixture {
  readonly runId: string;
  readonly marker: string;
  readonly userId: number;
  readonly contextId: number;
  readonly quoteId: number;
  readonly source: M06CheckoutSource;
  readonly paymentMethod: PaymentMethod;
  readonly subtotal: number;
  readonly discountAmount: number;
  readonly shippingFee: number;
  readonly totalAmount: number;
  readonly expiresAt: Date;
  readonly lines: readonly M06CheckoutLine[];
  readonly command: OrderPlacementCommand;
}

function invalidCheckout(
  field: string,
): never {
  throw new Error(
    `Invalid M06 checkout fixture: ${field}.`,
  );
}

function isPositiveInt32(
  value: number,
): boolean {
  return (
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647
  );
}

function validateFixture(
  fixture: Readonly<M06BaseFixture>,
): void {
  if (
    !/^[A-F0-9]{8}$/.test(fixture.runId) ||
    fixture.marker !==
      `BE04-M06-TEST-${fixture.runId}`
  ) {
    return invalidCheckout('marker');
  }

  if (
    fixture.email !==
      `${fixture.marker.toLowerCase()}@example.invalid` ||
    fixture.customerName !==
      `${fixture.marker} Customer` ||
    fixture.productName !==
      `${fixture.marker} Product`
  ) {
    return invalidCheckout('fixture identity');
  }

  if (
    !isPositiveInt32(fixture.userId) ||
    !isPositiveInt32(fixture.productId) ||
    !isPositiveInt32(fixture.addressId) ||
    fixture.variants.length === 0
  ) {
    return invalidCheckout('fixture identifiers');
  }

  const seen = new Set<number>();

  for (const variant of fixture.variants) {
    if (
      !isPositiveInt32(variant.variantId) ||
      seen.has(variant.variantId) ||
      !variant.sku.startsWith(
        `${fixture.marker}-`,
      )
    ) {
      return invalidCheckout('fixture variants');
    }

    seen.add(variant.variantId);
  }
}

function normalizeOptions(
  fixture: Readonly<M06BaseFixture>,
  options: Readonly<M06CheckoutOptions>,
) {
  validateFixture(fixture);

  const source = options.source ?? 'BUY_NOW';

  const paymentMethod =
    options.paymentMethod ?? PaymentMethod.COD;

  const ttlSeconds =
    options.ttlSeconds ?? 900;

  if (
    source !== 'BUY_NOW' &&
    source !== 'CART'
  ) {
    return invalidCheckout('source');
  }

  if (
    paymentMethod !== PaymentMethod.COD &&
    paymentMethod !== PaymentMethod.MOMO
  ) {
    return invalidCheckout('paymentMethod');
  }

  if (
    !Number.isSafeInteger(ttlSeconds) ||
    ttlSeconds < 1 ||
    ttlSeconds > 3600
  ) {
    return invalidCheckout('ttlSeconds');
  }

  const lines = (
    options.lines ?? [
      {
        variantId:
          fixture.variants[0].variantId,

        quantity: 1,
      },
    ]
  ).map((line) => ({
    variantId: line.variantId,
    quantity: line.quantity,
  }));

  if (
    lines.length === 0 ||
    lines.length > fixture.variants.length ||
    (
      source === 'BUY_NOW' &&
      lines.length !== 1
    )
  ) {
    return invalidCheckout('lines');
  }

  const available = new Set(
    fixture.variants.map(
      (variant) => variant.variantId,
    ),
  );

  const seen = new Set<number>();

  for (const line of lines) {
    if (
      !isPositiveInt32(line.variantId) ||
      !isPositiveInt32(line.quantity) ||
      !available.has(line.variantId) ||
      seen.has(line.variantId)
    ) {
      return invalidCheckout('line identity');
    }

    seen.add(line.variantId);
  }

  return {
    source,
    paymentMethod,
    ttlSeconds,
    lines,
  };
}

/**
 * Create a checkout context and quote using the
 * real M06 quote service on the guarded test DB.
 *
 * Both records belong to the same transaction.
 *
 * CART contexts are synthetic test contexts.
 * This helper does not exercise the M04 cart API.
 *
 * Only NONE promotion is supported here.
 *
 * No external requests or order creation.
 */
export async function createM06CheckoutFixture(
  fixture: Readonly<M06BaseFixture>,

  quoteService: CheckoutQuoteService,

  options: Readonly<M06CheckoutOptions> = {},
): Promise<M06CheckoutFixture> {
  const config = normalizeOptions(
    fixture,
    options,
  );

  const url = requireM06TestDatabaseUrl();

  if (
    process.env.BE04_M06_ALLOW_TEST_WRITES !==
    'YES'
  ) {
    return invalidCheckout(
      'test writes are not authorized',
    );
  }

  const prisma =
    await createM06TestPrismaClient(url);

  try {
    return await prisma.$transaction(
      async (tx): Promise<M06CheckoutFixture> => {
        // 1. Verify synthetic customer ownership.

        const customer = await tx.user.findUnique({
          where: {
            id: fixture.userId,
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            status: true,
            emailVerifiedAt: true,
          },
        });

        if (
          !customer ||
          customer.email !== fixture.email ||
          customer.fullName !== fixture.customerName ||
          customer.role !== UserRole.CUSTOMER ||
          customer.status !== UserStatus.ACTIVE ||
          customer.emailVerifiedAt === null
        ) {
          return invalidCheckout('customer');
        }

        // 2. Verify the fixture product.

        const product = await tx.product.findUnique({
          where: {
            id: fixture.productId,
          },
          select: {
            id: true,
            name: true,
            baseCode: true,
            status: true,
          },
        });

        if (
          !product ||
          product.baseCode !== fixture.marker ||
          product.name !== fixture.productName ||
          product.status !== ProductStatus.ACTIVE
        ) {
          return invalidCheckout('product');
        }

        // 3. Verify that the selected variants
        // belong to this fixture product.

        const variants =
          await tx.productVariant.findMany({
            where: {
              id: {
                in: config.lines.map(
                  (line) => line.variantId,
                ),
              },
              productId: fixture.productId,
            },
            select: {
              id: true,
              sku: true,
              isActive: true,
            },
          });

        if (
          variants.length !== config.lines.length
        ) {
          return invalidCheckout('variants');
        }

        const fixtureVariants = new Map(
          fixture.variants.map((variant) => [
            variant.variantId,
            variant,
          ]),
        );

        for (const variant of variants) {
          const expected =
            fixtureVariants.get(variant.id);

          if (
            !expected ||
            variant.sku !== expected.sku ||
            !variant.isActive
          ) {
            return invalidCheckout(
              'variant ownership',
            );
          }
        }

        // 4. Resolve the existing fixture address.

        const address =
          await tx.userAddress.findFirst({
            where: {
              id: fixture.addressId,
              userId: fixture.userId,
            },
            select: {
              recipientName: true,
              phone: true,
              addressLine: true,
            },
          });

        if (
          !address ||
          address.recipientName !==
            fixture.customerName ||
          address.phone !== fixture.phone
        ) {
          return invalidCheckout('address');
        }

        // 5. Create a synthetic checkout context.
        //
        // BUY_NOW requires id === variantId.
        // CART uses unique synthetic line IDs
        // within the persisted context.

        const expiresAt = new Date(
          Date.now() +
            config.ttlSeconds * 1000,
        );

        const items = config.lines.map(
          (line) => ({
            id: String(line.variantId),

            variantId: String(
              line.variantId,
            ),

            quantity: line.quantity,

            selected: true,

            eligible: true,
          }),
        ) satisfies Prisma.InputJsonArray;

        const context =
          await tx.checkoutContext.create({
            data: {
              userId: fixture.userId,

              source: config.source,

              items,

              expiresAt,
            },
          });

        // 6. Use the real M06 checkout quote service.
        //
        // Email is deliberately omitted from
        // the request address. The real service
        // resolves it from the customer account.

        const input: CheckoutQuoteDto = {
          checkoutContextId: String(
            context.id,
          ),

          paymentMethod:
            config.paymentMethod,

          promotionType:
            PromotionType.NONE,

          address: {
            recipientName:
              address.recipientName,

            phone: address.phone,

            addressLine:
              address.addressLine,

            province: 'M06 Test Province',

            ward: null,

            district: null,

            postalCode: null,
          },
        };

        const quote =
          await quoteService.create(
            tx,
            fixture.userId,
            input,
          );

        // 7. Verify the quote response.

        if (
          !/^[1-9][0-9]*$/.test(quote.id) ||
          !isPositiveInt32(Number(quote.id)) ||
          quote.checkoutContextId !==
            String(context.id) ||
          quote.currency !== 'VND' ||
          quote.promotionType !==
            PromotionType.NONE ||
          quote.requiresVerification !== false
        ) {
          return invalidCheckout(
            'quote response',
          );
        }

        // 8. Verify the persisted quote.

        const persisted =
          await tx.checkoutQuote.findUnique({
            where: {
              id: Number(quote.id),
            },
          });

        if (
          !persisted ||
          persisted.contextId !== context.id ||
          Number(
            persisted.subtotal.toString(),
          ) !== quote.subtotal ||
          Number(
            persisted.discountAmount.toString(),
          ) !== quote.discountAmount ||
          Number(
            persisted.shippingFee.toString(),
          ) !== quote.shippingFee ||
          Number(
            persisted.totalAmount.toString(),
          ) !== quote.totalAmount ||
          persisted.expiresAt.getTime() !==
            context.expiresAt.getTime()
        ) {
          return invalidCheckout(
            'persisted quote',
          );
        }

        // 9. Build the command for the real
        // OrderCreationApplicationService.

        const command: OrderPlacementCommand = {
          userId: fixture.userId,

          idempotencyKey:
            `M06-${fixture.runId}-${randomUUID()}`,

          input: {
            quoteId: quote.id,

            confirmedTotalAmount:
              quote.totalAmount,

            confirmed: true,

            note: `${fixture.marker} Order Test`,
          },
        };

        return {
          runId: fixture.runId,

          marker: fixture.marker,

          userId: fixture.userId,

          contextId: context.id,

          quoteId: Number(quote.id),

          source: config.source,

          paymentMethod:
            config.paymentMethod,

          subtotal: quote.subtotal,

          discountAmount:
            quote.discountAmount,

          shippingFee:
            quote.shippingFee,

          totalAmount:
            quote.totalAmount,

          expiresAt:
            persisted.expiresAt,

          lines: config.lines,

          command,
        };
      },

      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.RepeatableRead,

        timeout: 15_000,
      },
    );
  } finally {
    await prisma.$disconnect();
  }
}
