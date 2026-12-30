import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { qrPng } from './qr-png';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /** Adds List-Unsubscribe headers (broadcasts). */
  unsubscribeUrl?: string;
  unsubscribePostUrl?: string;
  /** Entry passes shown as QR pictures under the text. The payload is what check-in scans. */
  passes?: Pass[];
}

export interface Pass {
  payload: string;
  caption: string;
}

/** More pictures than this make a mail too heavy; every ticket link stays in the text. */
export const MAX_PASSES = 20;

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

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** The plain text as HTML (links clickable) followed by the passes as attached pictures. */
export function withPasses(text: string, passes: Pass[]) {
  const shown = passes.slice(0, MAX_PASSES);
  const body = escape(text).replace(
    /https?:\/\/[^\s<]+/g,
    (url) => `<a href="${url}">${url}</a>`,
  );
  const pictures = shown
    .map(
      (p, i) =>
        `<p><img src="cid:pass${i}@goathletix" width="220" height="220" alt="Entry pass QR code"><br>${escape(p.caption)}</p>`,
    )
    .join('');
  return {
    html: `<div style="white-space:pre-wrap;font-family:sans-serif">${body}</div>${pictures}`,
    attachments: shown.map((p, i) => ({
      filename: `entry-pass-${i + 1}.png`,
      content: qrPng(p.payload),
      contentType: 'image/png',
      cid: `pass${i}@goathletix`,
      contentDisposition: 'inline' as const,
    })),
  };
}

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
      const text = mail.unsubscribeUrl
        ? `${mail.text}\n\n--\nTo stop these messages: ${mail.unsubscribeUrl}`
        : mail.text;
      const info = (await this.transport.sendMail({
        from: cfg.from,
        to: oneLine(mail.to),
        subject: oneLine(mail.subject),
        text,
        ...(mail.passes?.length ? withPasses(text, mail.passes) : {}),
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
