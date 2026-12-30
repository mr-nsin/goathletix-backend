import { SellerService } from './seller.service';
import { fakeSupabase, isWrite, written } from './seller.testkit';

const SELLER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const live = { sections: [{ type: 'about' }] };

function setup() {
  const w = fakeSupabase((q) =>
    q.table === 'sellers'
      ? { data: { id: SELLER, storefront: { ...live } }, error: null }
      : [],
  );
  const service = new SellerService(w.supabase);
  const saved = () =>
    written(w.queries.find((q) => q.table === 'sellers' && isWrite(q))!)!
      .storefront;
  return { service, saved };
}

describe('store page drafts', () => {
  it('keeps the published page and adds the draft', async () => {
    const e = setup();
    await e.service.saveStorefront(
      SELLER,
      USER,
      [{ type: 'hero' }],
      { theme: 'pop' },
      true,
    );
    expect(e.saved()).toEqual({
      ...live,
      draft: { sections: [{ type: 'hero' }], design: { theme: 'pop' } },
    });
  });
  it('discards only the draft', async () => {
    const e = setup();
    await e.service.saveStorefront(SELLER, USER, null, undefined, true);
    expect(e.saved()).toEqual(live);
  });
  it('publishing replaces the page and drops the draft', async () => {
    const e = setup();
    await e.service.saveStorefront(SELLER, USER, [{ type: 'hero' }]);
    expect(e.saved()).toEqual({ sections: [{ type: 'hero' }] });
  });
});
