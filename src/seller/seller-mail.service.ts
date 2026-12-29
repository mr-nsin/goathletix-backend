import { Injectable, Logger } from '@nestjs/common';
import { MailService } from '../common/mail/mail.service';
import type { Message } from '../common/mail/templates';
import { SupabaseService } from '../supabase.service';
import {
  kycResultMessage,
  productReviewMessage,
  questionMessage,
  storeStatusMessage,
  teamInviteMessage,
} from './seller-mail.templates';

/**
 * Email to sellers (GA-078). No method ever throws: a mail problem never fails the action that caused it.
 * Does nothing (not even a database read) until mail is configured. Addresses and bodies are never logged.
 */
@Injectable()
export class SellerMailService {
  private readonly logger = new Logger(SellerMailService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail: MailService,
  ) {}

  kycResult(
    sellerId: string,
    status: 'verified' | 'rejected',
    note?: string | null,
  ) {
    return this.toStore(sellerId, (store) =>
      kycResultMessage({ store, status, note }),
    );
  }

  storeStatus(
    sellerId: string,
    status: 'active' | 'suspended',
    note?: string | null,
  ) {
    return this.toStore(sellerId, (store) =>
      storeStatusMessage({ store, status, note }),
    );
  }

  productReview(
    sellerId: string,
    product: { id: string; title: string },
    decision: 'approved' | 'rejected' | 'changes_requested',
    note?: string | null,
  ) {
    return this.toStore(sellerId, (store) =>
      productReviewMessage({
        store,
        productId: product.id,
        title: product.title,
        decision,
        note,
      }),
    );
  }

  newQuestion(sellerId: string, title: string, question: string) {
    return this.toStore(sellerId, (store) =>
      questionMessage({ store, title, question }),
    );
  }

  /** True when the invitation email was handed to the mail server. */
  async teamInvite(
    sellerId: string,
    email: string,
    role: string,
    acceptPath: string,
  ): Promise<boolean> {
    try {
      if (!this.mail.configured()) return false;
      const store = await this.store(sellerId);
      const sent = await this.mail.send({
        to: email,
        ...teamInviteMessage({
          store: store?.name ?? 'a store',
          role,
          acceptPath,
        }),
      });
      return sent.status === 'sent';
    } catch {
      this.logger.error('invitation mail failed');
      return false;
    }
  }

  /** The owner's sign-in address; the store's contact address when that cannot be read. */
  private async toStore(
    sellerId: string,
    message: (store: string) => Message,
  ): Promise<void> {
    try {
      if (!this.mail.configured()) return;
      const store = await this.store(sellerId);
      if (!store) return;
      let to: string | null | undefined;
      try {
        const res = await this.supabase.client.auth.admin.getUserById(
          store.owner_id,
        );
        to = res.data?.user?.email;
      } catch {
        to = null;
      }
      to ||= store.contact_email;
      if (to) await this.mail.send({ to, ...message(store.name) });
    } catch {
      this.logger.error('seller mail failed');
    }
  }

  private async store(sellerId: string) {
    const { data, error } = await this.supabase.client
      .from('sellers')
      .select('name, owner_id, contact_email')
      .eq('id', sellerId)
      .maybeSingle<{
        name: string;
        owner_id: string;
        contact_email: string | null;
      }>();
    if (error) throw new Error(error.code);
    return data;
  }
}
