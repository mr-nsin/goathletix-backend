/**
 * The only provider-specific part of custom domains (GA-074 phase 3): attaching a name at the edge and
 * getting it a TLS certificate. The hosting provider is not chosen yet, so the one implementation is
 * "manual". It must never claim that a certificate was issued or that a domain was attached.
 */
export const DOMAIN_HOSTING = 'domains:hosting';

export interface HostingState {
  /** 'attached' only when the provider confirms the domain serves HTTPS. */
  state: 'manual' | 'pending' | 'attached';
  note: string;
}

export interface DomainHosting {
  readonly provider: string;
  /** Called once DNS is proven. Safe to call again. */
  attach(hostname: string): Promise<HostingState>;
  detach(hostname: string): Promise<void>;
}

export const MANUAL_NOTE =
  'An administrator must attach this domain at the hosting provider and set up its certificate. Until then visitors cannot open it over HTTPS.';

export class ManualDomainHosting implements DomainHosting {
  readonly provider = 'manual';

  attach(): Promise<HostingState> {
    return Promise.resolve({ state: 'manual', note: MANUAL_NOTE });
  }

  detach(): Promise<void> {
    return Promise.resolve();
  }
}
