import type { Pass } from './mail.service';

/** Plain-text transactional messages. Pure, so each one has a test. */

export interface Message {
  subject: string;
  text: string;
  passes?: Pass[];
}

const rupees = (n: number) => `Rs ${n.toLocaleString('en-IN')}`;

export const siteUrl = (env: NodeJS.ProcessEnv = process.env): string =>
  (env.SITE_URL?.trim() || 'http://localhost:3001').replace(/\/+$/, '');

export function bookingMessage(m: {
  name: string;
  event: string;
  orderNumber: string;
  totalInr: number;
  tickets: { name: string; number: string; url: string; qr?: string }[];
}): Message {
  return {
    passes: passesOf(m.tickets),
    subject: `You are registered: ${m.event}`,
    text: [
      `Hi ${m.name},`,
      `Your booking ${m.orderNumber} for ${m.event} is confirmed.`,
      m.totalInr > 0
        ? `Amount paid: ${rupees(m.totalInr)}`
        : 'This entry is free.',
      m.tickets
        .map((t) => `${t.name} (${t.number})\nTicket: ${t.url}`)
        .join('\n\n'),
      'Show the QR code on your ticket at check-in.',
    ].join('\n\n'),
  };
}

const passesOf = (
  tickets: { name: string; number: string; qr?: string }[],
): Pass[] =>
  tickets.flatMap((t) =>
    t.qr ? [{ payload: t.qr, caption: `${t.name} (${t.number})` }] : [],
  );

/** `10 Jan 2027`, from `2027-01-10` without any timezone shift. */
const longDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
};

export function reminderMessage(m: {
  name: string;
  event: string;
  date: string;
  daysUntil: number;
  place: string;
  reportingTime?: string | null;
  tickets: { name: string; number: string; url: string; qr: string }[];
}): Message {
  const when =
    m.daysUntil === 0
      ? 'is today'
      : m.daysUntil === 1
        ? 'is tomorrow'
        : `is in ${m.daysUntil} days`;
  return {
    subject: `Reminder: ${m.event} ${when}`,
    passes: passesOf(m.tickets),
    text: [
      `Hi ${m.name},`,
      `${m.event} ${when}, on ${longDate(m.date)}.`,
      [
        m.place ? `Venue: ${m.place}` : '',
        m.reportingTime ? `Reporting time: ${m.reportingTime}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      m.tickets
        .map((t) => `${t.name} (${t.number})\nTicket: ${t.url}`)
        .join('\n\n'),
      'Show the QR code on your ticket at check-in.',
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

export function refundMessage(m: {
  name: string;
  event: string;
  amountInr: number;
}): Message {
  return {
    subject: `Refund sent: ${m.event}`,
    text: `Hi ${m.name},\n\nA refund of ${rupees(m.amountInr)} for ${m.event} has been sent to the payment method you used. Banks usually show it within 5 to 7 working days.`,
  };
}

export function lateRefundMessage(m: {
  name: string;
  event: string;
  amountInr: number;
}): Message {
  return {
    subject: `Payment returned: ${m.event}`,
    text: `Hi ${m.name},\n\nYour payment of ${rupees(m.amountInr)} for ${m.event} arrived after the hold on your place ended, so the booking was not made. The full amount is being returned to your payment method. You can book again if places are left.`,
  };
}

export function applicationMessage(m: {
  name: string;
  event: string;
  status: 'received' | 'approved' | 'rejected';
  url: string;
}): Message {
  const line = {
    received: `We received your application for ${m.event}. The organiser will decide, and we will email you.`,
    approved: `Your application for ${m.event} is approved. Book your place with your private link.`,
    rejected: `The organiser could not accept your application for ${m.event}.`,
  }[m.status];
  return {
    subject: `${m.status === 'received' ? 'Application received' : m.status === 'approved' ? 'Application approved' : 'Application update'}: ${m.event}`,
    text: `Hi ${m.name},\n\n${line}${m.status === 'rejected' ? '' : `\n\n${m.url}`}`,
  };
}

export function certificateMessage(m: {
  name: string;
  event: string;
  url: string;
  code: string;
}): Message {
  return {
    subject: `Your certificate: ${m.event}`,
    text: `Hi ${m.name},\n\nYour certificate for ${m.event} is ready. Download it from your ticket page:\n${m.url}\n\nVerification code: ${m.code}`,
  };
}
