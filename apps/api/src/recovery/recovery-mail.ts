import { companyLogoPng, companyMailHtml, companyMailPdf } from './company-mail.js';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

@Injectable()
export class RecoveryMail {
  private readonly logger = new Logger(RecoveryMail.name);

  constructor(private readonly config: ConfigService) {}

  ensureConfigured() {
    if (
      !this.config.get<string>('RECOVERY_MAIL_FROM')?.trim() ||
      !(
        this.config.get<string>('SMTP_PASSWORD') ?? this.config.get<string>('IONOS_SMTP_PASSWORD')
      )?.trim()
    ) {
      throw new ServiceUnavailableException('Der E-Mail-Versand ist noch nicht eingerichtet.');
    }
  }

  async send(
    recipient: string,
    subject: string,
    message: string,
    code?: string,
    documentTitle?: string,
    senderName?: string,
  ) {
    try {
      this.ensureConfigured();
      const from = this.config.getOrThrow<string>('RECOVERY_MAIL_FROM');
      const transport = nodemailer.createTransport({
        host: this.config.get<string>('SMTP_HOST') ?? 'smtp.ionos.de',
        port: 465,
        secure: true,
        auth: {
          user: from,
          pass:
            this.config.get<string>('SMTP_PASSWORD') ??
            this.config.getOrThrow<string>('IONOS_SMTP_PASSWORD'),
        },
        connectionTimeout: 7000,
        greetingTimeout: 7000,
        socketTimeout: 10000,
      });
      const logo = await companyLogoPng();
      const attachments = logo
        ? [
            {
              filename: 'ReluvoAI.png',
              content: logo,
              cid: 'reluvoai-logo',
              contentType: 'image/png',
            },
          ]
        : [];
      const link = message.match(
        /reluvoai:\/\/employee-password\?code=[a-f0-9]{64}\d{6}(?:&setup=1)?/,
      )?.[0];
      const companyLine = message.match(/^Firma: (.+)$/m)?.[1];
      const escapedCompany = companyLine?.replace(
        /[&<>"']/g,
        (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
      );
      const html = code
        ? '<div style="background:#f5f2fa;padding:24px;font-family:Arial,sans-serif;color:#241632">' +
          '<div style="max-width:460px;margin:auto;background:white;padding:28px;border-radius:14px">' +
          (attachments.length ? '<img src="cid:reluvoai-logo" width="144" alt="ReluvoAI">' : '') +
          '<h1 style="font-size:22px;color:#54278c">' +
          subject +
          '</h1>' +
          (escapedCompany
            ? '<p><strong>Firma: ' +
              escapedCompany +
              '</strong></p><p>Mit diesem Code bestätigen Sie Ihre E-Mail und die Zuordnung zu dieser Firma. Nur bestätigen, wenn diese Zuordnung richtig ist.</p>'
            : '') +
          '<p>Kopieren Sie den Einmalcode und fügen Sie ihn in der ReluvoAI-App ein.</p>' +
          '<p style="font: bold 28px monospace;text-align:center;color:#54278c;background:#f1e9fa;padding:16px">' +
          code +
          '</p><p>Der Code gilt 30 Minuten und kann einmal verwendet werden.</p>' +
          (link
            ? '<p><a style="color:#54278c;font-weight:bold" href="' +
              link.replace('&', '&amp;') +
              '">In der ReluvoAI-App öffnen</a></p>'
            : '') +
          '<p>Falls Sie keinen Code angefordert haben, können Sie diese E-Mail ignorieren.</p></div></div>'
        : companyMailHtml(documentTitle ?? subject, message, attachments.length > 0);
      const result = await transport.sendMail({
        from: { name: senderName ?? 'ReluvoAI', address: from },
        to: { name: '', address: recipient },
        subject,
        text: message.replace(/^## /gm, ''),
        html,
        attachments: documentTitle
          ? [
              ...attachments,
              {
                filename: 'ReluvoAI-Bestaetigung.pdf',
                content: await companyMailPdf(documentTitle, message),
                contentType: 'application/pdf',
              },
            ]
          : attachments,
      });
      return result.accepted.length > 0;
    } catch {
      this.logger.warn('Der Mailserver hat eine ReluvoAI-E-Mail nicht angenommen.');
      return false;
    }
  }
}
