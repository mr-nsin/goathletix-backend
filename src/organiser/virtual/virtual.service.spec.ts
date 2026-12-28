import { activityDateProblem } from './virtual.service';

describe('virtual activity date', () => {
  const check = (d: string) =>
    activityDateProblem(d, '2026-12-01', '2026-12-31', '2026-12-28');

  it('accepts a day inside the event, up to today', () => {
    expect(check('2026-12-01')).toBeNull();
    expect(check('2026-12-28')).toBeNull();
  });

  it('refuses future days, days before the event and unreal dates', () => {
    expect(check('2026-12-29')).toMatch(/future/);
    expect(check('2026-11-30')).toMatch(/on or after/);
    expect(check('2026-02-30')).toMatch(/real date/);
  });

  it('treats an event without an end date as one day', () => {
    expect(
      activityDateProblem('2026-12-02', '2026-12-01', null, '2026-12-28'),
    ).toMatch(/on or before/);
  });
});
