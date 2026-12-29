import { MailService, smtpConfig } from './mail.service';
import { NotifyService } from './notify.service';
import { bookingMessage } from './templates';

describe('mail', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('is off until a host and a sender are set, and says so instead of throwing', async () => {
    delete process.env.SMTP_HOST;
    expect(smtpConfig({})).toBeNull();
    await expect(
      new MailService().send({ to: 'a@b.co', subject: 's', text: 't' }),
    ).resolves.toEqual({
      status: 'skipped',
      error: 'email is not switched on',
    });
  });

  it('reports a failed send without throwing, and keeps headers on one line', async () => {
    process.env.SMTP_HOST = 'smtp.test';
    process.env.MAIL_FROM = 'a@goathletix.test';
    const sendMail = jest
      .fn()
      .mockRejectedValue(Object.assign(new Error('x'), { code: 'EAUTH' }));
    const mail = new MailService();
    mail.create = (() => ({ sendMail })) as never;
    await expect(
      mail.send({ to: 'b@c.co', subject: 'Hi\r\nBcc: x@y.z', text: 't' }),
    ).resolves.toEqual({ status: 'failed', error: 'EAUTH' });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'Hi Bcc: x@y.z' }),
    );
  });

  it('puts every ticket link in the confirmation', () => {
    const m = bookingMessage({
      name: 'A',
      event: 'Race',
      orderNumber: 'GA-1',
      totalInr: 0,
      tickets: [{ name: 'A', number: 'GA-1-1', url: 'https://x.test/t/abc' }],
    });
    expect(m.text).toContain('https://x.test/t/abc');
    expect(m.text).toContain('free');
  });

  it('never fails the caller when the database does', async () => {
    const supabase = {
      client: {
        from: () => {
          throw new Error('down');
        },
      },
    };
    const notify = new NotifyService(supabase as never, new MailService());
    await expect(notify.bookingConfirmed('o1')).resolves.toBeUndefined();
  });
});
