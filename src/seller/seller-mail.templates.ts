/** Plain-text messages to sellers (GA-078). Pure. None of them carries KYC details. */
import { siteUrl, type Message } from '../common/mail/templates';

const body = (store: string, lines: (string | null)[]) =>
  [`Hi ${store},`, ...lines.filter(Boolean)].join('\n\n');
const note = (label: string, text?: string | null) =>
  text ? `${label}: ${text}` : null;

export function kycResultMessage(m: {
  store: string;
  status: 'verified' | 'rejected';
  note?: string | null;
}): Message {
  const ok = m.status === 'verified';
  return {
    subject: ok ? 'Your KYC is verified' : 'Your KYC needs attention',
    text: body(m.store, [
      ok
        ? 'We have verified your business details.'
        : 'We could not verify your business details. Please correct them and send them again.',
      ok ? null : note('Note from GoAthletix', m.note),
      `${siteUrl()}/${ok ? 'seller' : 'become/seller'}`,
    ]),
  };
}

export function storeStatusMessage(m: {
  store: string;
  status: 'active' | 'suspended';
  note?: string | null;
}): Message {
  const ok = m.status === 'active';
  return {
    subject: ok ? 'Your store is approved' : 'Your store is suspended',
    text: body(m.store, [
      ok
        ? 'Your store is approved. Approved products are now visible to shoppers.'
        : 'Your store is suspended. It is not visible to shoppers.',
      ok ? null : note('Note from GoAthletix', m.note),
      `${siteUrl()}/seller`,
    ]),
  };
}

export function productReviewMessage(m: {
  store: string;
  productId: string;
  title: string;
  decision: 'approved' | 'rejected' | 'changes_requested';
  note?: string | null;
}): Message {
  const [subject, line] = {
    approved: ['Product approved', `"${m.title}" is approved.`],
    rejected: ['Product rejected', `"${m.title}" was not approved.`],
    changes_requested: [
      'Changes needed on a product',
      `"${m.title}" needs changes before it can go on sale.`,
    ],
  }[m.decision];
  return {
    subject: `${subject}: ${m.title}`,
    text: body(m.store, [
      line,
      m.decision === 'approved' ? null : note('Note from the reviewer', m.note),
      `${siteUrl()}/seller/products/${m.productId}`,
    ]),
  };
}

export function questionMessage(m: {
  store: string;
  title: string;
  question: string;
}): Message {
  return {
    subject: `New question about ${m.title}`,
    text: body(m.store, [
      `A shopper asked about "${m.title}":`,
      m.question,
      `Answer it here: ${siteUrl()}/seller/questions`,
    ]),
  };
}

export function teamInviteMessage(m: {
  store: string;
  role: string;
  acceptPath: string;
}): Message {
  return {
    subject: `You are invited to ${m.store} on GoAthletix`,
    text: [
      'Hi,',
      `You have been invited to help run ${m.store} on GoAthletix as ${m.role}.`,
      `Sign in with this email address and open: ${siteUrl()}${m.acceptPath}`,
      'The link works once. If you did not expect it, ignore this message.',
    ].join('\n\n'),
  };
}
