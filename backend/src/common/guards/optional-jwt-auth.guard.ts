import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Observable } from 'rxjs';
import { apiErrorPayload, ErrorCode } from '../errors/api-error';

@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
    }>();

    if (!request.headers.authorization) {
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser = unknown>(error: unknown, user: TUser): TUser {
    if (error || !user) {
      throw (
        error ??
        new UnauthorizedException(
          apiErrorPayload(
            ErrorCode.UNAUTHORIZED,
            'Phiên đăng nhập không hợp lệ hoặc đã hết hiệu lực.',
          ),
        )
      );
    }

    return user;
  }
}
