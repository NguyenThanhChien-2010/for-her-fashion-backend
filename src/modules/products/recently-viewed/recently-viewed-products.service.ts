import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProductStatus, Prisma } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../../common/errors/api-error';
import { PrismaService } from '../../prisma/prisma.service';
import { toPublicProductResponse } from '../catalog/public-product.mapper';

@Injectable()
export class RecentlyViewedProductsService {
  constructor(private readonly prisma: PrismaService) {}

  private badRequest(message: string): BadRequestException {
    return new BadRequestException(
      apiErrorPayload(ErrorCode.VALIDATION_ERROR, message),
    );
  }

  private parseId(value: string): number {
    if (!/^[1-9][0-9]*$/.test(value)) {
      throw this.badRequest('ID sản phẩm không hợp lệ.');
    }

    const id = Number(value);
    if (!Number.isSafeInteger(id) || id > 2147483647) {
      throw this.badRequest('ID sản phẩm vượt quá phạm vi hỗ trợ.');
    }

    return id;
  }

  async record(userId: number, productIdValue: string) {
    const productId = this.parseId(productIdValue);

    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        status: ProductStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException(
        apiErrorPayload(
          ErrorCode.NOT_FOUND,
          'Sản phẩm không tồn tại hoặc không được hiển thị.',
        ),
      );
    }

    await this.prisma.recentlyViewedProduct.upsert({
      where: {
        userId_productId: { userId, productId },
      },
      create: { userId, productId },
      update: { viewedAt: new Date() },
    });

    return {
      status: 'COMPLETED' as const,
      message: 'Đã ghi nhận sản phẩm vừa xem.',
    };
  }

  async listForUser(userId: number, page = 1, limit = 20) {
    if (!Number.isSafeInteger(page) || page < 1) {
      throw this.badRequest('page phải là số nguyên dương an toàn.');
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw this.badRequest('limit phải nằm trong khoảng 1 đến 100.');
    }

    const skip = (page - 1) * limit;
    if (!Number.isSafeInteger(skip)) {
      throw this.badRequest('Phân trang vượt quá phạm vi hỗ trợ.');
    }

    const where: Prisma.RecentlyViewedProductWhereInput = {
      userId,
      product: { is: { status: ProductStatus.ACTIVE } },
    };

    const [total, entries] = await Promise.all([
      this.prisma.recentlyViewedProduct.count({ where }),
      this.prisma.recentlyViewedProduct.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ viewedAt: 'desc' }, { productId: 'desc' }],
        include: {
          product: {
            include: {
              images: {
                orderBy: [
                  { sortOrder: Prisma.SortOrder.asc },
                  { id: Prisma.SortOrder.asc },
                ],
              },
            },
          },
        },
      }),
    ]);

    return {
      items: entries.map((entry) => ({
        ...toPublicProductResponse(entry.product),
        viewedAt: entry.viewedAt.toISOString(),
      })),
      pagination: { page, limit, total },
    };
  }
}
