import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PinoLogger } from 'nestjs-pino';
import { AuthTokenType, Prisma, User, UserRole, UserStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import type { PrismaTransactionClient } from '../../../common/database/prisma.service';
import { apiErrorPayload, ErrorCode, ErrorMessage } from '../../../common/errors/api-error';
import { hashIdempotencyRequest, IdempotencyService } from '../../../common/services/idempotency.service';
import { AuthService } from '../authentication/auth.service';
import {
  AccountResponse,
  AccountDetailResponse,
  ActionResult,
  PaginatedAccounts,
  parseContractId,
  toDatabaseStatus,
} from '../authentication/auth.types';
import {
  AccountQueryDto,
  AccountRoleUpdateDto,
  AccountStatusUpdateDto,
  InternalAccountCreateDto,
} from './dto/account.dto';

const INTERNAL_INVITATION_TTL_MS = 24 * 60 * 60 * 1000;

interface InternalAccountInvitation {
  userId: number;
  email: string;
  token: string;
}

@Injectable()
export class AdminAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly idempotency: IdempotencyService,
    private readonly events: EventEmitter2,
    private readonly logger: PinoLogger,
  ) {}

  async list(
    query: AccountQueryDto,
    requester: { id: string; role: UserRole },
  ): Promise<PaginatedAccounts> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const scope = this.buildListScope(query, requester.role);

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where: scope,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where: scope }),
    ]);

    return {
      items: users.map((user) => this.authService.toAccount(user)),
      pagination: { page, limit, total },
    };
  }

  private buildListScope(
    query: AccountQueryDto,
    requesterRole: UserRole,
  ): Prisma.UserWhereInput {
    const scope: Prisma.UserWhereInput =
      requesterRole === UserRole.ADMIN ? {} : { role: UserRole.CUSTOMER };

    this.applyRoleFilter(scope, query.role, requesterRole);
    this.applyStatusFilter(scope, query.status);
    this.applyCreatedAtFilter(scope, query.createdFrom, query.createdTo);
    this.applyKeywordFilter(scope, query.q);

    return scope;
  }

  private applyRoleFilter(
    scope: Prisma.UserWhereInput,
    role: AccountQueryDto['role'],
    requesterRole: UserRole,
  ): void {
    if (!role) return;

    if (requesterRole !== UserRole.ADMIN && role !== 'CUSTOMER') {
      throw new ForbiddenException(
        apiErrorPayload(
          ErrorCode.FORBIDDEN,
          'Chỉ quản trị viên được tra cứu tài khoản nội bộ.',
        ),
      );
    }

    scope.role = role;
  }

  private applyStatusFilter(
    scope: Prisma.UserWhereInput,
    status: AccountQueryDto['status'],
  ): void {
    if (status === 'LOCKED') {
      scope.status = UserStatus.LOCKED;
    } else if (status === 'ACTIVE') {
      scope.status = UserStatus.ACTIVE;
      scope.emailVerifiedAt = { not: null };
    } else if (status === 'PENDING_VERIFICATION') {
      scope.status = UserStatus.ACTIVE;
      scope.emailVerifiedAt = null;
    }
  }

  private applyCreatedAtFilter(
    scope: Prisma.UserWhereInput,
    createdFrom?: string,
    createdTo?: string,
  ): void {
    if (createdFrom && createdTo && createdFrom > createdTo) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.BAD_REQUEST,
          'Ngày bắt đầu không được sau ngày kết thúc.',
        ),
      );
    }

    if (createdFrom || createdTo) {
      scope.createdAt = {
        ...(createdFrom
          ? { gte: new Date(`${createdFrom}T00:00:00+07:00`) }
          : {}),
        ...(createdTo
          ? { lt: this.startOfNextLocalDay(createdTo) }
          : {}),
      };
    }
  }

  private applyKeywordFilter(
    scope: Prisma.UserWhereInput,
    query?: string,
  ): void {
    if (query) {
      const keyword = query.trim();
      if (keyword) {
        scope.OR = [
          { email: { contains: keyword } },
          { fullName: { contains: keyword } },
          { phone: { contains: keyword } },
        ];
      }
    }
  }

  async findOne(
    accountId: string,
    requester: { id: string; role: UserRole },
  ): Promise<AccountDetailResponse> {
    const numericId = parseContractId(accountId);
    if (numericId === null) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Không tìm thấy tài khoản.'),
      );
    }
    const user = await this.prisma.user.findFirst({
      where: {
        id: numericId,
        ...(requester.role === UserRole.ADMIN ? {} : { role: UserRole.CUSTOMER }),
      },
      include: { memberProfile: { select: { dateOfBirth: true } } },
    });
    if (!user) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Không tìm thấy tài khoản.'),
      );
    }
    return {
      ...this.authService.toAccount(user),
      dateOfBirth: user.memberProfile?.dateOfBirth?.toISOString().slice(0, 10) ?? null,
    };
  }

  async create(
    dto: InternalAccountCreateDto,
    idempotencyKey: string,
    requester: { id: string },
  ): Promise<AccountResponse> {
    let invitation: InternalAccountInvitation | null = null;
    const normalizedRequest = {
      fullName: dto.fullName.trim(),
      email: dto.email.trim().toLowerCase(),
      phone: dto.phone.trim(),
      role: dto.role,
    };
    const account = (await this.idempotency.execute(
      requester.id,
      idempotencyKey,
      'admin.accounts.create',
      async (tx) => {
        const created = await this.createAccount(tx, dto, requester.id);
        invitation = created.invitation;
        return {
          statusCode: 201,
          data: created.account as unknown as Prisma.JsonObject,
        };
      },
      hashIdempotencyRequest(normalizedRequest),
    )) as unknown as AccountResponse;

    if (invitation) this.events.emit('auth.internal_account_invitation', invitation);
    this.logger.info({ accountId: account.id }, 'Internal account create request completed');
    return account;
  }

  private async createAccount(
    tx: PrismaTransactionClient,
    dto: InternalAccountCreateDto,
    createdBy: string,
  ): Promise<{ account: AccountResponse; invitation: InternalAccountInvitation }> {
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone.trim();
    const duplicate = await tx.user.findFirst({
      where: { OR: [{ email }, { phone }] },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException(
        apiErrorPayload(
          ErrorCode.CONFLICT,
          'Email hoặc số điện thoại đã được đăng ký.',
        ),
      );
    }

    const token = randomBytes(32).toString('hex');
    const creatorId = parseContractId(createdBy);
    const user = await tx.user.create({
      data: {
        email,
        fullName: dto.fullName.trim(),
        phone,
        role: dto.role === 'ADMIN' ? UserRole.ADMIN : UserRole.STAFF,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: null,
        ...(creatorId !== null ? { createdBy: creatorId } : {}),
      },
    });
    await tx.authToken.create({
      data: {
        userId: user.id,
        type: AuthTokenType.SET_PASSWORD,
        tokenHash: this.hashToken(token),
        expiresAt: new Date(Date.now() + INTERNAL_INVITATION_TTL_MS),
      },
    });

    await this.createUserAuditLog(tx, {
      actorId: creatorId,
      action: 'INTERNAL_ACCOUNT_CREATE',
      entityId: String(user.id),
      after: {
        role: user.role,
        status: user.status,
      },
    });

    return {
      account: this.authService.toAccount(user),
      invitation: { userId: user.id, email, token },
    };
  }

  async resendInvitation(accountId: string, requesterId: string): Promise<ActionResult> {
    const numericId = this.requireAccountId(accountId);
    const user = await this.prisma.user.findFirst({
      where: {
        id: numericId,
        role: { in: [UserRole.STAFF, UserRole.ADMIN] },
        status: UserStatus.ACTIVE,
        emailVerifiedAt: null,
        passwordHash: null,
      },
      select: { id: true, email: true },
    });
    if (!user) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Không tìm thấy tài khoản đang chờ thiết lập.'),
      );
    }

    const token = randomBytes(32).toString('hex');
    await this.prisma.$transaction(async (tx) => {
      await tx.authToken.updateMany({
        where: { userId: user.id, type: AuthTokenType.SET_PASSWORD, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.authToken.create({
        data: {
          userId: user.id,
          type: AuthTokenType.SET_PASSWORD,
          tokenHash: this.hashToken(token),
          expiresAt: new Date(Date.now() + INTERNAL_INVITATION_TTL_MS),
        },
      });
      await this.createUserAuditLog(tx, {
        actorId: parseContractId(requesterId),
        action: 'INTERNAL_ACCOUNT_INVITATION_RESEND',
        entityId: String(user.id),
        after: { email: user.email },
      });
    });

    this.events.emit('auth.internal_account_invitation', {
      userId: user.id,
      email: user.email,
      token,
    });
    return {
      status: 'ACCEPTED',
      message: 'Đã gửi lại liên kết thiết lập mật khẩu.',
    };
  }

  private hashToken(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  async updateRole(
    accountId: string,
    dto: AccountRoleUpdateDto,
    requester: { id: string; role: UserRole },
  ): Promise<AccountResponse> {
    const numericId = this.requireAccountId(accountId);
    this.assertNotSelf(numericId, requester.id, 'role');
    const current = await this.getTargetOrThrow(numericId);

    if (current.role === UserRole.CUSTOMER) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.BAD_REQUEST,
          'Chỉ tài khoản nội bộ mới được phân vai trò qua endpoint này.',
        ),
      );
    }
    this.assertVersion(current.version, dto.version);

    await this.applyUserUpdate(
      numericId,
      dto.version,
      {
        role: dto.role === 'ADMIN' ? UserRole.ADMIN : UserRole.STAFF,
        version: { increment: 1 },
      },
      { action: 'ROLE_UPDATE', reason: dto.reason, actorId: requester.id },
      {
        preventLastActiveAdminRemoval:
          current.role === UserRole.ADMIN &&
          current.status === UserStatus.ACTIVE &&
          current.emailVerifiedAt !== null &&
          dto.role !== 'ADMIN',
      },
    );
    return this.reload(numericId);
  }

  async updateStatus(
    accountId: string,
    dto: AccountStatusUpdateDto,
    requester: { id: string; role: UserRole },
  ): Promise<AccountResponse> {
    const numericId = this.requireAccountId(accountId);
    this.assertNotSelf(numericId, requester.id, 'status');
    const current = await this.getTargetOrThrow(numericId);
    this.assertVersion(current.version, dto.version);

    const nextStatus = toDatabaseStatus(dto.status);
    await this.applyUserUpdate(
      numericId,
      dto.version,
      {
        status: nextStatus,
        version: { increment: 1 },
        ...(nextStatus === UserStatus.LOCKED
          ? { lockedReason: dto.reason }
          : { lockedReason: null }),
      },
      { action: 'STATUS_UPDATE', reason: dto.reason, actorId: requester.id },
      {
        revokeSessions: nextStatus === UserStatus.LOCKED,
        preventLastActiveAdminRemoval:
          nextStatus === UserStatus.LOCKED &&
          current.role === UserRole.ADMIN &&
          current.status === UserStatus.ACTIVE &&
          current.emailVerifiedAt !== null,
      },
    );
    return this.reload(numericId);
  }

  private async applyUserUpdate(
    accountId: number,
    version: number,
    data: Prisma.UserUpdateManyMutationInput,
    audit: { action: string; reason: string; actorId: string },
    options: {
      revokeSessions?: boolean;
      preventLastActiveAdminRemoval?: boolean;
    } = {},
  ): Promise<void> {
    const actorId = parseContractId(audit.actorId);
    await this.prisma.$transaction(async (tx) => {
      if (options.preventLastActiveAdminRemoval) {
        const activeAdmins = await tx.$queryRaw<Array<{ id: number }>>`
          SELECT \`id\`
          FROM \`users\`
          WHERE \`role\` = ${UserRole.ADMIN}
            AND \`status\` = ${UserStatus.ACTIVE}
            AND \`emailVerifiedAt\` IS NOT NULL
          ORDER BY \`id\`
          FOR UPDATE
        `;
        if (activeAdmins.length <= 1) {
          throw new ForbiddenException(
            apiErrorPayload(
              ErrorCode.FORBIDDEN,
              'Không thể hạ quyền hoặc khóa Admin hoạt động cuối cùng.',
            ),
          );
        }
      }

      const result = await tx.user.updateMany({
        where: { id: accountId, version },
        data,
      });
      if (!result.count) {
        throw new ConflictException(
          apiErrorPayload(ErrorCode.CONFLICT, ErrorMessage.CONFLICT_STATE),
        );
      }
      if (options.revokeSessions) {
        await tx.authSession.updateMany({
          where: { userId: accountId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await this.createUserAuditLog(tx, {
        actorId,
        action: audit.action,
        entityId: String(accountId),
        after: { reason: audit.reason },
      });
      this.logger.info(
        {
          action: audit.action,
          accountId,
          actorId: audit.actorId,
          reason: audit.reason,
        },
        'Account administration update',
      );
    });
  }

  private createUserAuditLog(
    tx: PrismaTransactionClient,
    audit: {
      actorId: number | null;
      action: string;
      entityId: string;
      after: Prisma.InputJsonObject;
    },
  ) {
    return tx.auditLog.create({
      data: {
        ...(audit.actorId !== null ? { actorId: audit.actorId } : {}),
        action: audit.action,
        entityType: 'User',
        entityId: audit.entityId,
        after: audit.after,
      },
    });
  }

  private async getTargetOrThrow(accountId: number): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id: accountId } });
    if (!user) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Không tìm thấy tài khoản.'),
      );
    }
    return user;
  }

  private async reload(accountId: number): Promise<AccountResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: accountId } });
    return this.authService.toAccount(user);
  }

  private requireAccountId(accountId: string): number {
    const numericId = parseContractId(accountId);
    if (numericId === null) {
      throw new NotFoundException(
        apiErrorPayload(ErrorCode.NOT_FOUND, 'Không tìm thấy tài khoản.'),
      );
    }
    return numericId;
  }

  private assertVersion(current: number, requested: number): void {
    if (current !== requested) {
      throw new ConflictException(
        apiErrorPayload(ErrorCode.CONFLICT, ErrorMessage.CONFLICT_STATE),
      );
    }
  }

  private assertNotSelf(
    accountId: number,
    requesterId: string,
    field: 'role' | 'status',
  ): void {
    // Tránh admin tự khóa hoặc hạ quyền tài khoản đang dùng.
    if (String(accountId) === requesterId) {
      throw new ForbiddenException(
        apiErrorPayload(
          ErrorCode.FORBIDDEN,
          `Bạn không thể tự thay đổi ${field === 'role' ? 'vai trò' : 'trạng thái'} của chính mình.`,
        ),
      );
    }
  }

  private startOfNextLocalDay(date: string): Date {
    const nextDay = new Date(`${date}T00:00:00+07:00`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    return nextDay;
  }
}
