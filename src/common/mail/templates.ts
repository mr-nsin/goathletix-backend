/** Plain-text transactional messages. Pure, so each one has a test. */

export interface Message {
  subject: string;
  text: string;
}

const rupees = (n: number) => `Rs ${n.toLocaleString('en-IN')}`;

export const siteUrl = (env: NodeJS.ProcessEnv = process.env): string =>
  (env.SITE_URL?.trim() || 'http://localhost:3001').replace(/\/+$/, '');

export function bookingMessage(m: {
  name: string;
  event: string;
  orderNumber: string;
  totalInr: number;
  tickets: { name: string; number: string; url: string }[];
}): Message {
  return {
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
