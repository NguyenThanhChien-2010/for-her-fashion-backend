import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Banner, Prisma, UserRole } from '@prisma/client';
import { apiErrorPayload, ErrorCode } from '../../common/errors/api-error';
import {
  hashIdempotencyRequest,
  IdempotencyService,
} from '../../common/services/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { BannerPositionValue } from './banner.constants';
import { BannerCreateDto } from './dto/banner-create.dto';
import { BannerPatchDto } from './dto/banner-patch.dto';
import { AdminBannerQueryDto, PublicBannerQueryDto } from './dto/banner-query.dto';
import { BannerResponseDto } from './dto/banner-response.dto';

type BannerWithFile = Banner & { file: { storageKey: string } };
type FileLookupClient = Pick<Prisma.TransactionClient, 'file'>;

export interface BannerRequester {
  id: string | number;
  role: UserRole;
}

export interface PaginatedBanners {
  items: BannerResponseDto[];
  pagination: { page: number; limit: number; total: number };
}

const bannerInclude = {
  file: { select: { storageKey: true } },
} satisfies Prisma.BannerInclude;

@Injectable()
export class BannersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async listPublic(query: PublicBannerQueryDto): Promise<BannerResponseDto[]> {
    const banners = await this.prisma.banner.findMany({
      where: {
        isActive: true,
        ...(query.position ? { position: query.position } : {}),
      },
      include: bannerInclude,
      orderBy: [{ position: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
    });

    return banners.map((banner) => this.toResponse(banner));
  }

  async listAdmin(query: AdminBannerQueryDto): Promise<PaginatedBanners> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.BannerWhereInput = {
      ...(query.position ? { position: query.position } : {}),
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
    };

    const [banners, total] = await Promise.all([
      this.prisma.banner.findMany({
        where,
        include: bannerInclude,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ position: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.banner.count({ where }),
    ]);

    return {
      items: banners.map((banner) => this.toResponse(banner)),
      pagination: { page, limit, total },
    };
  }

  async getAdmin(bannerId: string): Promise<BannerResponseDto> {
    const banner = await this.prisma.banner.findUnique({
      where: { id: this.parseId(bannerId) },
      include: bannerInclude,
    });

    if (!banner) this.notFound();
    return this.toResponse(banner);
  }

  async create(
    dto: BannerCreateDto,
    idempotencyKey: string,
    requester: BannerRequester,
  ): Promise<BannerResponseDto> {
    this.assertManager(requester);
    const fileId = this.parseId(dto.fileId);
    const actorId = this.parseId(String(requester.id));
    const normalized = this.normalizeCreate(dto);

    try {
      const result = await this.idempotency.execute(
        String(requester.id),
        idempotencyKey,
        'admin.banners.create',
        async (tx) => {
          await this.assertBannerFile(tx, fileId);
          const banner = await tx.banner.create({
            data: { ...normalized, fileId },
            include: bannerInclude,
          });
          const response = this.toResponse(banner);

          await tx.auditLog.create({
            data: {
              actorId,
              action: 'BANNER_CREATE',
              entityType: 'Banner',
              entityId: String(banner.id),
              after: response as unknown as Prisma.JsonObject,
            },
          });

          return { statusCode: 201, data: response as unknown as Prisma.JsonObject };
        },
        hashIdempotencyRequest({ ...normalized, fileId }),
      );

      return result as unknown as BannerResponseDto;
    } catch (error) {
      this.handleDatabaseError(error);
      throw error;
    }
  }

  async update(
    bannerId: string,
    dto: BannerPatchDto,
    requester: BannerRequester,
  ): Promise<BannerResponseDto> {
    this.assertManager(requester);
    this.assertPatchHasChanges(dto);
    const id = this.parseId(bannerId);
    const actorId = this.parseId(String(requester.id));

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.banner.findUnique({
          where: { id },
          include: bannerInclude,
        });
        if (!existing) this.notFound();

        const data = this.normalizePatch(dto);
        if (dto.fileId !== undefined) {
          const fileId = this.parseId(dto.fileId);
          await this.assertBannerFile(tx, fileId);
          data.fileId = fileId;
        }

        const updated = await tx.banner.update({
          where: { id },
          data,
          include: bannerInclude,
        });
        const response = this.toResponse(updated);

        await tx.auditLog.create({
          data: {
            actorId,
            action: 'BANNER_UPDATE',
            entityType: 'Banner',
            entityId: String(id),
            before: this.toResponse(existing) as unknown as Prisma.JsonObject,
            after: response as unknown as Prisma.JsonObject,
          },
        });

        return response;
      });
    } catch (error) {
      this.handleDatabaseError(error);
      throw error;
    }
  }

  async remove(bannerId: string, requester: BannerRequester): Promise<void> {
    this.assertAdmin(requester);
    const id = this.parseId(bannerId);
    const actorId = this.parseId(String(requester.id));

    await this.prisma.$transaction(async (tx) => {
      const banner = await tx.banner.findUnique({
        where: { id },
        include: bannerInclude,
      });
      if (!banner) this.notFound();

      await tx.banner.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'BANNER_DELETE',
          entityType: 'Banner',
          entityId: String(id),
          before: this.toResponse(banner) as unknown as Prisma.JsonObject,
          after: { deleted: true },
        },
      });
    });
  }

  private normalizeCreate(dto: BannerCreateDto): Omit<Prisma.BannerUncheckedCreateInput, 'fileId'> {
    return {
      title: this.normalizeNullable(dto.title),
      description: this.normalizeNullable(dto.description),
      buttonText: this.normalizeNullable(dto.buttonText),
      linkUrl: this.normalizeNullable(dto.linkUrl),
      position: dto.position,
      sortOrder: dto.sortOrder ?? 0,
      isActive: dto.isActive ?? true,
    };
  }

  private normalizePatch(dto: BannerPatchDto): Prisma.BannerUncheckedUpdateInput {
    const data: Prisma.BannerUncheckedUpdateInput = {};
    if (dto.title !== undefined) data.title = this.normalizeNullable(dto.title);
    if (dto.description !== undefined) data.description = this.normalizeNullable(dto.description);
    if (dto.buttonText !== undefined) data.buttonText = this.normalizeNullable(dto.buttonText);
    if (dto.linkUrl !== undefined) data.linkUrl = this.normalizeNullable(dto.linkUrl);
    if (dto.position !== undefined) data.position = dto.position;
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    return data;
  }

  private assertPatchHasChanges(dto: BannerPatchDto): void {
    const fields: Array<keyof BannerPatchDto> = [
      'fileId',
      'title',
      'description',
      'buttonText',
      'linkUrl',
      'position',
      'sortOrder',
      'isActive',
    ];
    if (!fields.some((field) => dto[field] !== undefined)) {
      throw new BadRequestException(
        apiErrorPayload(ErrorCode.VALIDATION_ERROR, 'Cần có ít nhất một trường cập nhật.'),
      );
    }
  }

  private async assertBannerFile(client: FileLookupClient, fileId: number): Promise<void> {
    const file = await client.file.findUnique({
      where: { id: fileId },
      select: { purpose: true },
    });
    if (!file) {
      throw new NotFoundException(apiErrorPayload(ErrorCode.NOT_FOUND, 'Tệp ảnh không tồn tại.'));
    }
    if (file.purpose !== 'BANNER') {
      throw new ConflictException(
        apiErrorPayload(ErrorCode.CONFLICT, 'Tệp phải được tải lên với purpose BANNER.'),
      );
    }
  }

  private toResponse(banner: BannerWithFile): BannerResponseDto {
    return {
      id: String(banner.id),
      fileId: String(banner.fileId),
      imageUrl: `/uploads/${banner.file.storageKey}`,
      title: banner.title,
      description: banner.description,
      buttonText: banner.buttonText,
      linkUrl: banner.linkUrl,
      position: banner.position as BannerPositionValue,
      sortOrder: banner.sortOrder,
      isActive: banner.isActive,
      createdAt: banner.createdAt.toISOString(),
      updatedAt: banner.updatedAt.toISOString(),
    };
  }

  private normalizeNullable(value: string | null | undefined): string | null {
    if (value == null) return null;
    const normalized = value.trim();
    return normalized || null;
  }

  private parseId(value: string): number {
    if (!/^[1-9][0-9]*$/.test(value)) {
      throw new BadRequestException(apiErrorPayload(ErrorCode.VALIDATION_ERROR, 'ID không hợp lệ.'));
    }
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id > 2147483647) {
      throw new BadRequestException(apiErrorPayload(ErrorCode.VALIDATION_ERROR, 'ID vượt phạm vi cho phép.'));
    }
    return id;
  }

  private assertManager(requester: BannerRequester): void {
    if (requester.role !== UserRole.ADMIN && requester.role !== UserRole.STAFF) {
      throw new ForbiddenException(
        apiErrorPayload(ErrorCode.FORBIDDEN, 'Bạn không có quyền quản lý banner.'),
      );
    }
  }

  private assertAdmin(requester: BannerRequester): void {
    if (requester.role !== UserRole.ADMIN) {
      throw new ForbiddenException(apiErrorPayload(ErrorCode.FORBIDDEN, 'Chỉ ADMIN được xóa banner.'));
    }
  }

  private notFound(): never {
    throw new NotFoundException(apiErrorPayload(ErrorCode.NOT_FOUND, 'Banner không tồn tại.'));
  }

  private handleDatabaseError(error: unknown): void {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return;
    if (error.code === 'P2003') {
      throw new ConflictException(
        apiErrorPayload(ErrorCode.CONFLICT, 'Tệp banner không hợp lệ hoặc đang được tham chiếu.'),
      );
    }
    if (error.code === 'P2034') {
      throw new ConflictException(
        apiErrorPayload(ErrorCode.CONFLICT, 'Có cập nhật đồng thời. Vui lòng thử lại.'),
      );
    }
  }
}
