import { formatLog, log } from './log';

describe('formatLog', () => {
  const now = new Date('2026-12-19T10:00:00.000Z');

  it('writes one line of JSON with ts, level and msg', () => {
    const text = formatLog('info', 'hello', {}, now);
    expect(text).not.toContain('\n');
    expect(JSON.parse(text)).toEqual({
      ts: '2026-12-19T10:00:00.000Z',
      level: 'info',
      msg: 'hello',
    });
  });

  it('includes the request id and extra fields, and reduces an Error to its message', () => {
    const parsed = JSON.parse(
      formatLog(
        'error',
        'failed',
        { requestId: 'abc-12345', ms: 5, err: new Error('boom') },
        now,
      ),
    ) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      requestId: 'abc-12345',
      ms: 5,
      err: 'boom',
    });
    expect(JSON.stringify(parsed)).not.toContain('stack');
  });

  it('does not let a field overwrite ts, level or msg', () => {
    const parsed = JSON.parse(
      formatLog('warn', 'real', { level: 'x', msg: 'y', ts: 'z' }, now),
    ) as Record<string, unknown>;
    expect(parsed.level).toBe('warn');
    expect(parsed.msg).toBe('real');
    expect(parsed.ts).toBe('2026-12-19T10:00:00.000Z');
  });

  it('log() writes warnings to console.warn', () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    log('warn', 'careful');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(spy.mock.calls[0][0] as string)).toMatchObject({
      level: 'warn',
      msg: 'careful',
    });
    spy.mockRestore();
  });
});
