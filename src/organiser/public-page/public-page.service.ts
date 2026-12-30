import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { failWith, isMissing, notSetUp } from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import { cleanPage, storedPage } from './public-page.logic';

interface Row {
  published: unknown;
  draft: unknown;
}

/** The organiser's own page design: a draft to work on, and what visitors see. */
@Injectable()
export class PublicPageService {
  private readonly logger = new Logger(PublicPageService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async get(organizerId: string) {
    const org = await this.supabase.client
      .from('organizers')
      .select('slug')
      .eq('id', organizerId)
      .maybeSingle<{ slug: string | null }>();
    if (org.error) failWith(this.logger, 'load the organiser', org.error);
    const { data, error } = await this.supabase.client
      .from('organiser_pages')
      .select('published, draft')
      .eq('organizer_id', organizerId)
      .maybeSingle<Row>();
    if (error && !isMissing(error))
      failWith(this.logger, 'load your page', error);
    return {
      supported: !error,
      slug: org.data?.slug ?? null,
      published: storedPage(data?.published),
      draft: storedPage(data?.draft),
    };
  }

  /**
   * publish: the page goes live and the draft is cleared. Otherwise only the draft changes. reset: back to the standard
   * page. discard: drop the draft and keep what is live.
   */
  async save(
    organizerId: string,
    userId: string,
    body: { page?: unknown; action: 'draft' | 'publish' | 'reset' | 'discard' },
  ) {
    let change: Partial<Row>;
    if (body.action === 'reset') change = { published: null, draft: null };
    else if (body.action === 'discard') change = { draft: null };
    else {
      if (body.page === undefined)
        throw new BadRequestException('Send the page to save');
      const page = cleanPage(body.page);
      if (JSON.stringify(page).length > 48_000)
        throw new BadRequestException(
          'The page is too long. Shorten some text',
        );
      change =
        body.action === 'publish'
          ? { published: page, draft: null }
          : { draft: page };
    }
    const { error } = await this.supabase.client.from('organiser_pages').upsert(
      {
        organizer_id: organizerId,
        ...change,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'organizer_id' },
    );
    if (error) {
      if (isMissing(error)) throw notSetUp();
      failWith(this.logger, 'save your page', error);
    }
    await writeAudit(this.supabase, {
      organizerId,
      actorUserId: userId,
      action: `organizer.page_${body.action}`,
      entityType: 'organizer',
      entityId: organizerId,
      summary: {
        draft: 'Saved a draft of the public page',
        publish: 'Published the public page',
        reset: 'Returned the public page to the standard layout',
        discard: 'Discarded the public page draft',
      }[body.action],
    });
    return this.get(organizerId);
  }
}
