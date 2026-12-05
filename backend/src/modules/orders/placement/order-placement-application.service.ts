import {
  ORDER_DURABLE_REPLAY_EXPIRES_AT,
} from './order-placement.constants';

import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

import { Prisma } from '@prisma/client';

import {
  IdempotencyService,
} from '../../../common/services/idempotency.service';

import {
  OrderDuplicateGuard,
} from './idempotency/order-duplicate.guard';

import {
  buildOrderIdempotencyIdentity,
} from './idempotency/order-idempotency.identity';

import type {
  OrderIdempotencyIdentity,
} from './idempotency/order-idempotency.identity';

import {
  OrderPlacementValidationService,
} from './order-placement-validation.service';

import type {
  ValidatedOrderPlacement,
} from './order-placement-validation.service';

import type {
  OrderCreateDto,
} from './dto/order-create.dto';

import type {
  OrderPlacementCommand,
} from './order-placement.types';

export interface OrderPlacementTransactionContext {
  readonly tx: Prisma.TransactionClient;
  readonly identity: Readonly<OrderIdempotencyIdentity>;
  readonly input: Readonly<OrderCreateDto>;
  readonly placement: ValidatedOrderPlacement;
}

export type OrderPlacementOperation<
  T extends Prisma.JsonValue,
> = (
  context: OrderPlacementTransactionContext,
) => Promise<{
  statusCode: number;
  data: T;
}>;

@Injectable()
export class OrderPlacementApplicationService {
  constructor(
    private readonly idempotency: IdempotencyService,

    private readonly duplicateGuard: OrderDuplicateGuard,

    private readonly placementValidation: OrderPlacementValidationService,
  ) {}

  /**
   * Internal orchestration boundary.
   *
   * Common Idempotency owns the transaction.
   * The operation must perform all persistence using
   * the supplied transaction client.
   *
   * No external network calls or nested transactions.
   */
  async execute<T extends Prisma.JsonValue>(
    command: Readonly<OrderPlacementCommand>,
    operation: OrderPlacementOperation<T>,
  ): Promise<T> {
    const userId = command.userId;

    const identity = buildOrderIdempotencyIdentity(
      userId,
      command.idempotencyKey,
      command.input,
    );

    // Reconstruct the input from the exact hashed
    // request to avoid mutation during async execution.
    const input: Readonly<OrderCreateDto> =
      Object.freeze({
        quoteId: identity.request.quoteId,

        confirmedTotalAmount:
          identity.request.confirmedTotalAmount,

        confirmed: identity.request.confirmed,

        ...(identity.request.note === null
          ? {}
          : { note: identity.request.note }),
      });

    Object.freeze(identity.request);
    Object.freeze(identity);

    return this.idempotency.execute<T>(
      identity.subjectKey,
      identity.key,
      identity.scope,

      async (tx) => {
        await this.duplicateGuard.assertNotExists(
          tx,
          userId,
          identity.key,
        );

        const placement =
          await this.placementValidation.validate(
            tx,
            userId,
            input,
          );

        const result = await operation({
          tx,
          identity,
          input,
          placement,
        });

        if (result.statusCode !== 201) {
          throw new InternalServerErrorException(
            'Invalid order creation result.',
          );
        }

        // Preserve the original request hash and response
        // beyond the Common Idempotency 24-hour TTL.
        //
        // The claim is still PROCESSING here.
        // Common Idempotency completes it after this callback.
        //
        // All changes use the same transaction and must
        // roll back together if any stage fails.
        const retained = await tx.idempotencyKey.updateMany({
          where: {
            subjectKey: identity.subjectKey,
            scope: identity.scope,
            key: identity.key,
            requestHash: identity.requestHash,
            state: 'PROCESSING',
          },
          data: {
            expiresAt: new Date(
              ORDER_DURABLE_REPLAY_EXPIRES_AT,
            ),
          },
        });

        if (retained.count !== 1) {
          throw new InternalServerErrorException(
            'Unable to retain order idempotency record.',
          );
        }

        return result;
      },

      identity.requestHash,
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
