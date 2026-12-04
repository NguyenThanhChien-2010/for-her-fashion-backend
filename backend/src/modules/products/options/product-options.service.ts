
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

import {
  Prisma,
  UserRole,
} from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import {
  hashIdempotencyRequest,
  IdempotencyService,
} from '../../../common/services/idempotency.service';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';
import { ColorCreateDto } from './dto/color-create.dto';
import { SizeCreateDto } from './dto/size-create.dto';
import type { ProductRequester } from '../catalog/products.service';

const DEFAULT_COLOR_GROUP_NAME = 'Màu chuẩn';

@Injectable()
export class ProductOptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  private badRequest(message: string): BadRequestException {
    return new BadRequestException(
      apiErrorPayload(
        ErrorCode.VALIDATION_ERROR,
        message,
      ),
    );
  }

  private conflict(message: string): ConflictException {
    return new ConflictException(
      apiErrorPayload(ErrorCode.CONFLICT, message),
    );
  }

  async createColor(
    dto: ColorCreateDto,
    idempotencyKey: string,
    requester: ProductRequester,
  ) {
    if (requester.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        apiErrorPayload(
          ErrorCode.FORBIDDEN,
          'Chỉ ADMIN được tạo màu chuẩn.',
        ),
      );
    }

    const name = dto.name.trim();
    const skuSuffix = dto.skuSuffix.trim().toUpperCase();
    const hex = dto.hex?.trim().toUpperCase() ?? null;
    const actorId = Number(requester.id);

    if (!name || name.length > 60) {
      throw this.badRequest('Tên màu phải có từ 1 đến 60 ký tự.');
    }

    if (!/^[A-Z0-9]{1,10}$/.test(skuSuffix)) {
      throw this.badRequest(
        'Hậu tố SKU chỉ được chứa 1–10 chữ cái ASCII hoặc chữ số.',
      );
    }

    if (hex !== null && !/^#[0-9A-F]{6}$/.test(hex)) {
      throw this.badRequest('Mã màu phải có định dạng HEX #RRGGBB.');
    }

    if (
      !Number.isSafeInteger(actorId) ||
      actorId < 1 ||
      actorId > 2147483647
    ) {
      throw this.badRequest('ID tài khoản không hợp lệ.');
    }

    try {
      return await this.idempotency.execute(
        String(actorId),
        idempotencyKey,
        'admin.colors.create',
        async (tx) => {
          const group = await tx.colorGroup.upsert({
            where: { name: DEFAULT_COLOR_GROUP_NAME },
            update: { name: DEFAULT_COLOR_GROUP_NAME },
            create: { name: DEFAULT_COLOR_GROUP_NAME },
            select: { id: true },
          });

          const color = await tx.color.create({
            data: {
              name,
              skuSuffix,
              hex,
              groupId: group.id,
            },
            select: {
              id: true,
              name: true,
              skuSuffix: true,
              hex: true,
              groupId: true,
            },
          });

          const response = {
            id: String(color.id),
            name: color.name,
            skuSuffix: color.skuSuffix,
            hex: color.hex,
            groupId: String(color.groupId),
          };

          await tx.auditLog.create({
            data: {
              actorId,
              action: 'COLOR_CREATE',
              entityType: 'Color',
              entityId: String(color.id),
              after: response as unknown as Prisma.JsonObject,
            },
          });

          return {
            statusCode: 201,
            data: response as unknown as Prisma.JsonObject,
          };
        },
        hashIdempotencyRequest({
          name,
          skuSuffix,
          hex,
          groupName: DEFAULT_COLOR_GROUP_NAME,
        }),
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw this.conflict('Tên màu hoặc hậu tố SKU đã tồn tại.');
      }

      throw error;
    }
  }

  private parsePageLimit(
    rawPage?: string,
    rawLimit?: string,
  ) {
    const parse = (
      value: string | undefined,
      field: string,
      fallback: number,
    ): number => {
      if (value === undefined) {
        return fallback;
      }

      if (!/^[1-9][0-9]*$/.test(value)) {
        throw this.badRequest(
          `${field} phải là số nguyên dương.`,
        );
      }

      const result = Number(value);

      if (!Number.isSafeInteger(result)) {
        throw this.badRequest(
          `${field} vượt quá phạm vi hỗ trợ.`,
        );
      }

      return result;
    };

    const page = parse(rawPage, 'page', 1);
    const limit = parse(rawLimit, 'limit', 20);

    if (limit > 100) {
      throw this.badRequest(
        'limit không được lớn hơn 100.',
      );
    }

    const skip = (page - 1) * limit;

    if (!Number.isSafeInteger(skip)) {
      throw this.badRequest(
        'page vượt quá phạm vi hỗ trợ.',
      );
    }

    return { page, limit, skip };
  }

  // ==========================================
  // GET /api/v1/admin/colors
  // ==========================================

  async listColors(
    page?: string,
    limit?: string,
  ) {
    const pagination = this.parsePageLimit(
      page,
      limit,
    );

    const where: Prisma.ColorWhereInput = {};

    const [items, total] = await Promise.all([
      this.prisma.color.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [
          { name: Prisma.SortOrder.asc },
          { id: Prisma.SortOrder.asc },
        ],
        select: {
          id: true,
          name: true,
          skuSuffix: true,
          hex: true,
          groupId: true,
        },
      }),

      this.prisma.color.count({ where }),
    ]);

    return {
      items: items.map((color) => ({
        id: String(color.id),
        name: color.name,
        skuSuffix: color.skuSuffix,
        hex: color.hex,
        groupId: String(color.groupId),
      })),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
      },
    };
  }

  // ==========================================
  // GET /api/v1/admin/sizes
  // ==========================================

  async listSizes(
    page?: string,
    limit?: string,
  ) {
    const pagination = this.parsePageLimit(
      page,
      limit,
    );

    const where: Prisma.SizeWhereInput = {};

    const [items, total] = await Promise.all([
      this.prisma.size.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [
          { sortOrder: Prisma.SortOrder.asc },
          { code: Prisma.SortOrder.asc },
        ],
        select: {
          code: true,
          name: true,
          skuSuffix: true,
        },
      }),

      this.prisma.size.count({ where }),
    ]);

    return {
      items: items.map((size) => ({
        code: size.code,
        label: size.name,
        skuSuffix: size.skuSuffix,
      })),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
      },
    };
  }

  async createSize(
    dto: SizeCreateDto,
    idempotencyKey: string,
    requester: ProductRequester,
  ) {
    if (requester.role !== UserRole.ADMIN && requester.role !== UserRole.STAFF) {
      throw new ForbiddenException(
        apiErrorPayload(ErrorCode.FORBIDDEN, 'Chỉ ADMIN hoặc STAFF được tạo size.'),
      );
    }

    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();
    const skuSuffix = dto.skuSuffix.trim().toUpperCase();
    const actorId = Number(requester.id);

    if (!/^[A-Z0-9]{1,10}$/.test(code)) {
      throw this.badRequest('Mã size chỉ được chứa 1–10 chữ cái ASCII hoặc chữ số.');
    }
    if (!name || name.length > 60) {
      throw this.badRequest('Tên size phải có từ 1 đến 60 ký tự.');
    }
    if (!/^[A-Z0-9]{1,10}$/.test(skuSuffix)) {
      throw this.badRequest('Hậu tố SKU chỉ được chứa 1–10 chữ cái ASCII hoặc chữ số.');
    }
    if (!Number.isSafeInteger(actorId) || actorId < 1 || actorId > 2147483647) {
      throw this.badRequest('ID tài khoản không hợp lệ.');
    }

    try {
      return await this.idempotency.execute(
        String(actorId),
        idempotencyKey,
        'admin.sizes.create',
        async (tx) => {
          const maxSortOrder = await tx.size.aggregate({
            _max: { sortOrder: true },
          });
          const sortOrder = (maxSortOrder._max.sortOrder ?? -1) + 1;
          if (!Number.isSafeInteger(sortOrder) || sortOrder > 2147483647) {
            throw this.badRequest('Không thể xác định thứ tự hiển thị cho size mới.');
          }

          const size = await tx.size.create({
            data: { code, name, skuSuffix, sortOrder },
            select: { code: true, name: true, skuSuffix: true },
          });
          const response = {
            code: size.code,
            label: size.name,
            skuSuffix: size.skuSuffix,
          };

          await tx.auditLog.create({
            data: {
              actorId,
              action: 'SIZE_CREATE',
              entityType: 'Size',
              entityId: size.code,
              after: response as unknown as Prisma.JsonObject,
            },
          });

          return {
            statusCode: 201,
            data: response as unknown as Prisma.JsonObject,
          };
        },
        hashIdempotencyRequest({ code, name, skuSuffix }),
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw this.conflict('Mã size hoặc hậu tố SKU đã tồn tại.');
      }
      throw error;
    }
  }
}
