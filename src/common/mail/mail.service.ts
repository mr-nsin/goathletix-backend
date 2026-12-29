import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /** Adds List-Unsubscribe headers (broadcasts). */
  unsubscribeUrl?: string;
  unsubscribePostUrl?: string;
}

export interface MailResult {
  status: 'sent' | 'skipped' | 'failed';
  error?: string;
  messageId?: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

/** Null until SMTP_HOST and MAIL_FROM are set. */
export function smtpConfig(
  env: NodeJS.ProcessEnv = process.env,
): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim();
  const from = env.MAIL_FROM?.trim();
  if (!host || !from) return null;
  const port = Number(env.SMTP_PORT) || 587;
  return {
    host,
    port,
    from,
    user: env.SMTP_USER?.trim() || undefined,
    pass: env.SMTP_PASS || undefined,
  };
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

/** Sends over SMTP. Never throws: a mail problem must not fail a booking. Addresses and bodies are never logged. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transport: Transporter | null = null;

  /** Replaced in tests. */
  create: typeof createTransport = createTransport;

  configured(): boolean {
    return smtpConfig() !== null;
  }

  async send(mail: Mail): Promise<MailResult> {
    const cfg = smtpConfig();
    if (!cfg) {
      this.logger.log('mail not sent: SMTP is not configured');
      return { status: 'skipped', error: 'email is not switched on' };
    }
    try {
      this.transport ??= this.create({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.port === 465,
        requireTLS: cfg.port !== 465 && Boolean(cfg.user),
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? '' } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      const headers: Record<string, string> = {};
      if (mail.unsubscribePostUrl) {
        headers['List-Unsubscribe'] = `<${mail.unsubscribePostUrl}>`;
        headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
      }
      const info = (await this.transport.sendMail({
        from: cfg.from,
        to: oneLine(mail.to),
        subject: oneLine(mail.subject),
        text: mail.unsubscribeUrl
          ? `${mail.text}\n\n--\nTo stop these messages: ${mail.unsubscribeUrl}`
          : mail.text,
        headers,
      })) as { messageId?: string };
      return { status: 'sent', messageId: info.messageId };
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'SMTP_ERROR';
      this.logger.error(`mail failed: ${code}`);
      return { status: 'failed', error: code };
    }
  }
}
