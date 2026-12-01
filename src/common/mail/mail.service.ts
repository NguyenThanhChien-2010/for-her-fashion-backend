import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Transporter } from 'nodemailer';
import {
  createSmtpTransport,
  readSmtpSettings,
  SmtpSettings,
} from './smtp-settings';

@Injectable()
export class MailService {
  private readonly settings: SmtpSettings | null;
  private readonly missingSettings: string[];
  private readonly transporter: Transporter | null;
  private readonly disabledCode: string | null;
  private readonly frontendUrl: string;

  constructor(config: ConfigService) {
    this.frontendUrl = config.get<string>('FRONTEND_URL', 'http://localhost:3001');
    const result = readSmtpSettings({
      SMTP_HOST: config.get<string>('SMTP_HOST'),
      SMTP_PORT: String(config.get<number>('SMTP_PORT', 587)),
      SMTP_USER: config.get<string>('SMTP_USER'),
      SMTP_PASSWORD: config.get<string>('SMTP_PASSWORD'),
      SMTP_FROM: config.get<string>('SMTP_FROM'),
    });

    this.settings = result.settings;
    this.missingSettings = result.missing;
    const isTestEnvironment = config.get<string>('NODE_ENV') === 'test';
    if (isTestEnvironment) {
      this.disabledCode = 'SMTP_DISABLED_IN_TEST';
    } else if (!this.settings) {
      this.disabledCode = 'SMTP_NOT_CONFIGURED';
    } else {
      this.disabledCode = null;
    }
    this.transporter = this.disabledCode
      ? null
      : createSmtpTransport(this.settings!);
  }

  async sendVerificationEmail(to: string, token: string): Promise<void> {
    const { transporter, settings } = this.requireTransport();

    await transporter.sendMail({
      from: { name: 'For Her Fashion', address: settings.from },
      to,
      subject: 'Xác thực tài khoản - For Her Fashion',
      text: [
        'Xin chào Quý Khách,',
        '',
        'Cảm ơn bạn đã đăng ký tài khoản tại For Her Fashion. Vui lòng sử dụng mã dưới đây để xác thực địa chỉ email và hoàn tất đăng ký:',
        'Mã xác thực:',
        token,
        '',
        'Mã có hiệu lực trong 24 giờ, chỉ sử dụng một lần. Để bảo vệ tài khoản, bạn vui lòng không chia sẻ mã này với người khác.',
        'Nếu bạn không đăng ký tài khoản, bạn có thể bỏ qua email này.',
        '',
        'Trân trọng,',
        'For Her Fashion',
      ].join('\n'),
      html: [
        '<p>Xin chào Quý Khách,</p>',
        '<p>Cảm ơn bạn đã đăng ký tài khoản tại For Her Fashion. Vui lòng sử dụng mã dưới đây để xác thực địa chỉ email và hoàn tất đăng ký:</p>',
        '<p><strong>Mã xác thực</strong></p>',
        `<p><strong>${token}</strong></p>`,
        '<p>Mã có hiệu lực trong 24 giờ, chỉ sử dụng một lần. Để bảo vệ tài khoản, bạn vui lòng không chia sẻ mã này với người khác.</p>',
        '<p>Nếu bạn không đăng ký tài khoản, bạn có thể bỏ qua email này.</p>',
        '<p>Trân trọng,<br><strong>For Her Fashion</strong></p>',
      ].join(''),
    });
  }

  async sendPasswordResetEmail(to: string, token: string): Promise<void> {
    const { transporter, settings } = this.requireTransport();

    await transporter.sendMail({
      from: { name: 'For Her Fashion', address: settings.from },
      to,
      subject: 'Xác nhận yêu cầu đặt lại mật khẩu - For Her Fashion',
      text: [
        'Xin chào Quý khách,',
        '',
        'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản For Her Fashion của bạn. Vui lòng sử dụng mã dưới đây để tiếp tục:',
        'Mã đặt lại mật khẩu:',
        token,
        '',
        'Mã có hiệu lực trong 30 phút và chỉ sử dụng một lần. Để bảo vệ tài khoản, Quý khách vui lòng không chia sẻ mã này với người khác.',
        'Nếu Quý khách không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này. Mật khẩu hiện tại của Quý khách sẽ không thay đổi.',
        '',
        'Trân trọng,',
        'For Her Fashion',
      ].join('\n'),
      html: [
        '<p>Xin chào Quý khách,</p>',
        '<p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản For Her Fashion của bạn. Vui lòng sử dụng mã dưới đây để tiếp tục:</p>',
        '<p><strong>Mã đặt lại mật khẩu</strong></p>',
        `<p><strong>${token}</strong></p>`,
        '<p>Mã có hiệu lực trong 30 phút và chỉ sử dụng một lần. Để bảo vệ tài khoản, Quý khách vui lòng không chia sẻ mã này với người khác.</p>',
        '<p>Nếu Quý khách không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này. Mật khẩu hiện tại của Quý khách sẽ không thay đổi.</p>',
        '<p>Trân trọng,<br><strong>For Her Fashion</strong></p>',
      ].join(''),
    });
  }

  async sendInternalAccountInvitationEmail(to: string, token: string): Promise<void> {
    const { transporter, settings } = this.requireTransport();
    const setupUrl = new URL('/set-password', this.frontendUrl);
    setupUrl.hash = `token=${encodeURIComponent(token)}`;
    const link = setupUrl.toString();
    const escapedLink = link.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

    await transporter.sendMail({
      from: { name: 'For Her Fashion', address: settings.from },
      to,
      subject: 'Kích hoạt & Thiết lập mật khẩu tài khoản nhân viên | For Her Fashion',
      text: [
        'Xin chào,',
        '',
        'Chào mừng bạn gia nhập đội ngũ For Her Fashion!',
        'Tài khoản nhân viên của bạn trên hệ thống đã được khởi tạo thành công. Vui lòng truy cập đường dẫn dưới đây để thiết lập mật khẩu và hoàn tất kích hoạt tài khoản:',
        link,
        '',
        'Lưu ý bảo mật: Đường dẫn này chỉ có hiệu lực một lần trong vòng 24 giờ kể từ thời điểm nhận email. Nếu bạn không yêu cầu hoặc không mong đợi email này, vui lòng bỏ qua.',
        '',
        'Trân trọng,',
        'For Her Fashion',
      ].join('\n'),
      html: [
        '<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px;">',
        '<p>Xin chào,</p>',
        '<p>Chào mừng bạn gia nhập đội ngũ <strong>For Her Fashion</strong>!</p>',
        '<p>Tài khoản nhân viên của bạn trên hệ thống đã được khởi tạo thành công. Vui lòng nhấn vào nút bên dưới để thiết lập mật khẩu và hoàn tất kích hoạt tài khoản:</p>',
        `<p style="margin: 24px 0;"><a href="${escapedLink}" style="background-color: #1a1a1a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Thiết lập mật khẩu</a></p>`,
        '<p style="font-size: 13px; color: #666;"><em>Lưu ý bảo mật: Đường dẫn này chỉ sử dụng được một lần và có hiệu lực trong vòng <strong>24 giờ</strong>. Nếu bạn không mong đợi email này, vui lòng bỏ qua.</em></p>',
        '<p>Trân trọng,<br><strong>For Her Fashion</strong></p>',
        '</div>',
      ].join(''),
    });
  }

  private requireTransport(): {
    transporter: Transporter;
    settings: SmtpSettings;
  } {
    if (this.transporter && this.settings) {
      return { transporter: this.transporter, settings: this.settings };
    }

    const error = new Error(
      this.disabledCode === 'SMTP_NOT_CONFIGURED'
        ? `SMTP is not configured; missing ${this.missingSettings.join(', ')}.`
        : 'SMTP sending is disabled in tests.',
    );
    Object.assign(error, { code: this.disabledCode ?? 'SMTP_DISABLED' });
    throw error;
  }
}
