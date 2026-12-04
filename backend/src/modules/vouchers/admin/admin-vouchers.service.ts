import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DiscountType, Prisma } from '@prisma/client';

import { apiErrorPayload, ErrorCode } from '../../../common/errors/api-error';
import {
  hashIdempotencyRequest,
  IdempotencyService,
} from '../../../common/services/idempotency.service';
import { POSITIVE_INT32_ID_PATTERN } from '../../../common/validators/positive-int32-id';
import { PrismaService } from '../../prisma/prisma.service';
import { toVoucherResponse, VOUCHER_SORT_COLUMNS } from '../voucher.rules';
import type { VoucherStatus } from '../voucher.rules';
import type {
  VoucherCreateDto,
  VoucherListQueryDto,
  VoucherPatchDto,
} from './dto/voucher.dto';

const PERCENT_VOUCHERS = { discountType: DiscountType.PERCENT };
const DAY_MS = 24 * 60 * 60 * 1000;

function invalid(field: string, message: string): BadRequestException {
  return new BadRequestException(
    apiErrorPayload(ErrorCode.VALIDATION_ERROR, message, [{ field, message }]),
  );
}

function versionConflict(): ConflictException {
  return new ConflictException(
    apiErrorPayload(
      ErrorCode.VERSION_CONFLICT,
      'Mã ưu đãi vừa thay đổi. Vui lòng tải lại.',
    ),
  );
}

function vietnamDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+07:00`);
}

function dateFilters(query: VoucherListQueryDto): Prisma.VoucherWhereInput[] {
  const filters: Prisma.VoucherWhereInput[] = [];
  if (query.activeFrom && query.activeTo && query.activeFrom > query.activeTo) {
    throw invalid(
      'activeTo',
      'Ngày kết thúc bộ lọc phải từ ngày bắt đầu trở đi.',
    );
  }
  if (query.activeOn) {
    const start = vietnamDayStart(query.activeOn);
    filters.push({
      startsAt: { lt: new Date(start.getTime() + DAY_MS) },
      endsAt: { gt: start },
    });
  }
  if (query.activeFrom)
    filters.push({ endsAt: { gt: vietnamDayStart(query.activeFrom) } });
  if (query.activeTo) {
    filters.push({
      startsAt: {
        lt: new Date(vietnamDayStart(query.activeTo).getTime() + DAY_MS),
      },
    });
  }
  return filters;
}

function statusFilter(
  status: VoucherStatus | undefined,
  now: Date,
): Prisma.VoucherWhereInput {
  switch (status) {
    case 'INACTIVE':
      return { isActive: false };
    case 'UPCOMING':
      return { isActive: true, startsAt: { gt: now } };
    case 'ACTIVE':
      return { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } };
    case 'EXPIRED':
      return { isActive: true, endsAt: { lte: now } };
    default:
      return {};
  }
}

function checkTerms(
  percent: number | undefined,
  startsAt: Date,
  endsAt: Date,
): void {
  if (
    percent !== undefined &&
    new Prisma.Decimal(percent).decimalPlaces() > 2
  ) {
    throw invalid(
      'percent',
      'Tỷ lệ giảm được hỗ trợ tối đa hai chữ số thập phân.',
    );
  }
  if (
    startsAt.getUTCFullYear() < 1000 ||
    endsAt.getUTCFullYear() > 9999 ||
    !(startsAt < endsAt)
  ) {
    throw invalid(
      'endsAt',
      'Thời điểm kết thúc phải sau thời điểm bắt đầu trong phạm vi hỗ trợ.',
    );
  }
}

@Injectable()
export class AdminVouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  list(query: VoucherListQueryDto) {
    const {
      page = 1,
      limit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = query;
    const now = new Date();
    const where: Prisma.VoucherWhereInput = {
      ...PERCENT_VOUCHERS,
      ...statusFilter(query.status, now),
      AND: dateFilters(query),
      ...(query.q
        ? { code: { contains: query.q.replace(/[\\%_]/g, '\\$&') } }
        : {}),
    };
    const orderBy: Prisma.VoucherOrderByWithRelationInput =
      sortBy === 'maxDiscountAmount'
        ? {
            maxDiscount: {
              sort: sortOrder,
              nulls: sortOrder === 'asc' ? 'last' : 'first',
            },
          }
        : { [VOUCHER_SORT_COLUMNS[sortBy]]: sortOrder };
    const skip = (page - 1) * limit;

    return this.prisma.$transaction(
      async (tx) => {
        const total = await tx.voucher.count({ where });
        const vouchers =
          skip >= total
            ? []
            : await tx.voucher.findMany({
                where,
                skip,
                take: limit,
                orderBy: [orderBy, { id: sortOrder }],
              });
        return {
          items: vouchers.map((voucher) => toVoucherResponse(voucher, now)),
          pagination: { page, limit, total },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async get(id: number) {
    return toVoucherResponse(
      await this.findVoucher(this.prisma, id),
      new Date(),
    );
  }

  create(actorId: number, key: string, input: VoucherCreateDto) {
    const data = {
      code: input.code,
      discountType: DiscountType.PERCENT,
      discountValue: input.percent,
      maxDiscount: input.maxDiscountAmount,
      minOrderAmount: input.minSubtotal ?? 0,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      isActive: input.isActive,
    };
    checkTerms(input.percent, data.startsAt, data.endsAt);

    return this.idempotency.execute(
      String(actorId),
      key,
      'POST /admin/vouchers',
      async (tx) => {
        const voucher = await tx.voucher.create({ data });
        const after = toVoucherResponse(voucher, new Date());
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'VOUCHER_CREATE',
            entityType: 'Voucher',
            entityId: after.id,
            after,
          },
        });
        return { statusCode: HttpStatus.CREATED, data: after };
      },
      hashIdempotencyRequest(data),
    );
  }

  update(actorId: number, id: number, input: VoucherPatchDto) {
    const changes = {
      code: input.code,
      discountValue: input.percent,
      maxDiscount: input.maxDiscountAmount,
      minOrderAmount: input.minSubtotal,
      startsAt:
        input.startsAt === undefined ? undefined : new Date(input.startsAt),
      endsAt: input.endsAt === undefined ? undefined : new Date(input.endsAt),
      isActive: input.isActive,
    };
    if (Object.values(changes).every((value) => value === undefined)) {
      throw invalid(
        'body',
        'Hãy cung cấp ít nhất một trường để sửa mã ưu đãi.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const before = await this.findVoucher(tx, id);
      if (before.version !== input.version) throw versionConflict();
      checkTerms(
        input.percent,
        changes.startsAt ?? before.startsAt,
        changes.endsAt ?? before.endsAt,
      );

      if (input.code !== undefined && input.code !== before.code) {
        const legacyOrder = await tx.order.findFirst({
          where: { voucherId: null, voucherCode: before.code },
          select: { id: true },
        });
        if (legacyOrder) {
          throw new ConflictException(
            apiErrorPayload(
              ErrorCode.CONFLICT,
              'Mã đang được tham chiếu trong lịch sử đơn hàng cũ, hãy giữ nguyên mã.',
            ),
          );
        }
      }

      const changed = await tx.voucher.updateMany({
        where: { id, version: input.version, ...PERCENT_VOUCHERS },
        data: { ...changes, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw versionConflict();

      const voucher = await this.findVoucher(tx, id);
      const now = new Date();
      const after = toVoucherResponse(voucher, now);
      await tx.auditLog.create({
        data: {
          actorId,
          action:
            before.isActive && !voucher.isActive
              ? 'VOUCHER_DISABLE'
              : 'VOUCHER_UPDATE',
          entityType: 'Voucher',
          entityId: String(id),
          before: toVoucherResponse(before, now),
          after,
        },
      });
      return after;
    });
  }

  remove(actorId: number, id: number, ifMatch: string | undefined) {
    const header = ifMatch?.trim();
    const version =
      header?.startsWith('"') && header.endsWith('"')
        ? header.slice(1, -1)
        : '';
    if (!POSITIVE_INT32_ID_PATTERN.test(version)) {
      throw invalid(
        'If-Match',
        'If-Match phải chứa phiên bản trong ngoặc kép, ví dụ "3".',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Khóa mã trước khi kiểm tra đơn để giao dịch chốt đơn không tạo tham chiếu mới xen giữa.
      await tx.$queryRaw`SELECT id FROM vouchers WHERE id = ${id} FOR UPDATE`;
      const voucher = await this.findVoucher(tx, id);
      if (voucher.version !== Number(version)) throw versionConflict();

      const used = await tx.order.findFirst({
        where: { OR: [{ voucherId: id }, { voucherCode: voucher.code }] },
        select: { id: true },
      });
      if (used) {
        throw new ConflictException(
          apiErrorPayload(
            ErrorCode.CONFLICT,
            'Mã đã được dùng trong đơn hàng. Hãy ngừng hiệu lực để giữ lịch sử.',
          ),
        );
      }

      await tx.voucher.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'VOUCHER_DELETE',
          entityType: 'Voucher',
          entityId: String(id),
          before: toVoucherResponse(voucher, new Date()),
          after: { deleted: true },
        },
      });
    });
  }

  private async findVoucher(tx: Prisma.TransactionClient, id: number) {
    const voucher = await tx.voucher.findUnique({
      where: { id, ...PERCENT_VOUCHERS },
    });
    if (!voucher) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Mã ưu đãi không tồn tại.'),
      );
    }
    return voucher;
  }
}
