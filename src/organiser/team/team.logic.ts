/** j***@d***.com: first letter of the name and of the domain, the top-level part kept. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${local[0]}***@${host[0] ?? ''}***${tld}`;
}

export interface MemberState {
  role: string;
  status: string;
}

/** True when the change would leave the organiser without an active owner. */
export function removesOwner(
  current: MemberState,
  next: Partial<MemberState>,
): boolean {
  if (current.role !== 'owner' || current.status !== 'active') return false;
  const role = next.role ?? current.role;
  const status = next.status ?? current.status;
  return role !== 'owner' || status !== 'active';
}
