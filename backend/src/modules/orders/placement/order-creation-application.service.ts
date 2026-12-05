import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

import {
  OrderPlacementApplicationService,
} from './order-placement-application.service';

import {
  OrderCreationOrchestrationService,
} from './order-creation-orchestration.service';

import {
  OrderCreationMetadataService,
} from './order-creation-metadata.service';

import {
  mapOrderCreationResponse,
} from './order-creation-response.mapper';

import type {
  OrderCreationResponse,
} from './order-creation-response.mapper';

import type {
  OrderPlacementCommand,
} from './order-placement.types';

@Injectable()
export class OrderCreationApplicationService {
  constructor(
    private readonly placement: OrderPlacementApplicationService,

    private readonly orchestration: OrderCreationOrchestrationService,

    private readonly metadata: OrderCreationMetadataService,
  ) {}

  /**
   * Create an order through the existing placement boundary.
   *
   * Common Idempotency owns the database transaction.
   *
   * All creation stages use the original transaction client.
   * The callback is skipped when an existing response is replayed.
   *
   * No nested transactions, external requests or independent commits.
   */
  async create(
    command: Readonly<OrderPlacementCommand>,
  ): Promise<OrderCreationResponse> {
    return this.placement.execute<OrderCreationResponse>(
      command,

      async (context) => {
        // 1. Persist the order, deduct inventory,
        // reserve promotions and record outboxes.
        const { order } =
          await this.orchestration.execute(context);

        // 2. Verify the resulting order belongs to
        // the validated customer and checkout quote.
        if (
          order.userId !== context.placement.userId ||
          order.checkoutQuoteId !== context.placement.quoteId ||
          order.idempotencyKey !== context.identity.key
        ) {
          throw new InternalServerErrorException(
            'Inconsistent order creation result.',
          );
        }

        // 3. Resolve response metadata with the
        // same transaction client.
        const metadata = await this.metadata.resolve(
          context.tx,
          order,
        );

        // 4. Convert persistence data to JSON-safe
        // response data before transaction completion.
        const data = mapOrderCreationResponse(
          order,
          metadata,
        );

        // 5. The placement boundary retains the
        // durable idempotency record.
        // Common Idempotency saves the response
        // and commits the transaction.
        return {
          statusCode: 201,
          data,
        };
      },
    );
  }
}
