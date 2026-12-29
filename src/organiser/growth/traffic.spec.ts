import { summariseTraffic } from './traffic.service';

const row = (source: string, via: string, ref_code: string, views: number) => ({
  source,
  via,
  ref_code,
  views,
  visitors: 1,
  checkouts: 0,
  payment_steps: 0,
  bookings: 0,
});

describe('traffic summary', () => {
  it('totals by source, by widget or direct, and by link code', () => {
    const out = summariseTraffic([
      row('social', 'direct', 'abc', 3),
      row('social', 'widget', '', 2),
      row('direct', 'direct', '', 1),
    ]);
    expect(out.totals.views).toBe(6);
    expect(out.totals.visitors).toBe(3);
    expect(out.by_source[0]).toMatchObject({ key: 'social', views: 5 });
    expect(out.by_via.map((v) => v.key)).toEqual(['direct', 'widget']);
    expect(out.by_ref).toEqual([
      expect.objectContaining({ key: 'abc', views: 3 }),
    ]);
  });
});
