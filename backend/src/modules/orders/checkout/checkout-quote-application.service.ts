import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import type { CheckoutQuoteDto } from './checkout-quote.dto';
import { CheckoutQuoteService } from './checkout-quote.service';

@Injectable()
export class CheckoutQuoteApplicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkoutQuote: CheckoutQuoteService,
  ) {}

  create(userId: number, input: CheckoutQuoteDto) {
    return this.prisma.$transaction(
      (tx) => this.checkoutQuote.create(tx, userId, input),
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }
}
