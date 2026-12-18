import { AsyncLocalStorage } from 'async_hooks';
import { SetMetadata } from '@nestjs/common';

export interface AuditStore {
  /** True once any code in this request has written an audit row. */
  audited: boolean;
}

export const auditStore = new AsyncLocalStorage<AuditStore>();

/** Called by every explicit audit writer, so the global interceptor does not write a second row. */
export function markAudited(): void {
  const store = auditStore.getStore();
  if (store) store.audited = true;
}

export const AUDITED_KEY = 'audit:self-audited';

/** Marks a handler (or controller) whose service already writes its own audit row. */
export const Audited = (): MethodDecorator & ClassDecorator =>
  SetMetadata(AUDITED_KEY, true);
