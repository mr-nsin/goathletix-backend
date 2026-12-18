/**
 * One-line JSON logs: {ts, level, msg, requestId?, ...fields}. Used by the health and schema-check
 * code; existing Nest Logger calls are untouched. Never pass secrets or raw error stacks as fields.
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogFields {
  requestId?: string;
  [key: string]: unknown;
}

export function formatLog(
  level: LogLevel,
  msg: string,
  fields: LogFields = {},
  now: Date = new Date(),
): string {
  const { requestId, ...rest } = fields;
  const line: Record<string, unknown> = {
    ts: now.toISOString(),
    level,
    msg,
  };
  if (requestId) line.requestId = requestId;
  for (const [k, v] of Object.entries(rest)) {
    if (k === 'ts' || k === 'level' || k === 'msg') continue;
    line[k] = v instanceof Error ? v.message : v;
  }
  return JSON.stringify(line);
}

export function log(level: LogLevel, msg: string, fields?: LogFields): void {
  const text = formatLog(level, msg, fields);
  if (level === 'error') console.error(text);
  else if (level === 'warn') console.warn(text);
  else console.log(text);
}

export const logger = {
  debug: (msg: string, f?: LogFields) => log('debug', msg, f),
  info: (msg: string, f?: LogFields) => log('info', msg, f),
  warn: (msg: string, f?: LogFields) => log('warn', msg, f),
  error: (msg: string, f?: LogFields) => log('error', msg, f),
};
