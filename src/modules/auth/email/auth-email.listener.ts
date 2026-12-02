import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PinoLogger } from 'nestjs-pino';
import { MailService } from '../../../common/mail/mail.service';
import { safeSmtpErrorCode } from '../../../common/mail/smtp-settings';

interface EmailVerificationEvent {
  userId: number;
  email: string;
  token: string;
}

interface PasswordResetEvent {
  userId: number;
  email: string;
  token: string;
}

interface InternalAccountInvitationEvent {
  userId: number;
  email: string;
  token: string;
}

@Injectable()
export class AuthEmailListener {
  constructor(
    private readonly mail: MailService,
    private readonly logger: PinoLogger,
  ) {}

  @OnEvent('auth.email_verification')
  handleEmailVerification(event: EmailVerificationEvent): void {
    void this.mail
      .sendVerificationEmail(event.email, event.token)
      .catch((error: unknown) => {
        const code = safeSmtpErrorCode(error);

        this.logger.error(
          { userId: event.userId, errorCode: code },
          'Email verification delivery failed',
        );
      });
  }

  @OnEvent('auth.password_reset')
  handlePasswordReset(event: PasswordResetEvent): void {
    void this.mail
      .sendPasswordResetEmail(event.email, event.token)
      .catch((error: unknown) => {
        const code = safeSmtpErrorCode(error);

        this.logger.error(
          { userId: event.userId, errorCode: code },
          'Password reset email delivery failed',
        );
      });
  }

  @OnEvent('auth.internal_account_invitation')
  handleInternalAccountInvitation(event: InternalAccountInvitationEvent): void {
    void this.mail
      .sendInternalAccountInvitationEmail(event.email, event.token)
      .catch((error: unknown) => {
        const code = safeSmtpErrorCode(error);

        this.logger.error(
          { userId: event.userId, errorCode: code },
          'Internal account invitation delivery failed',
        );
      });
  }
}
