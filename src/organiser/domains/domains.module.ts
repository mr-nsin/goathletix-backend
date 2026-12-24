import { Module } from '@nestjs/common';
import { Resolver } from 'dns/promises';
import { AuthModule } from '../../auth/auth.module';
import { PublicThrottleModule } from '../../common/throttle/public-throttle.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { DomainRecheck } from './domain-recheck';
import { DNS_RESOLVER, type DnsResolver } from './dns-verify';
import { DOMAIN_HOSTING, ManualDomainHosting } from './domain-hosting';
import {
  DomainsController,
  PublicDomainsController,
} from './domains.controller';
import { DomainsService } from './domains.service';
import { VerifiedOrigins } from './verified-origins';

/** Organiser custom domains (GA-074 phase 3). */
@Module({
  imports: [AuthModule, PublicThrottleModule],
  controllers: [DomainsController, PublicDomainsController],
  providers: [
    DomainsService,
    DomainRecheck,
    VerifiedOrigins,
    OrganiserManagerGuard,
    {
      provide: DNS_RESOLVER,
      useFactory: (): DnsResolver => new Resolver({ timeout: 4000, tries: 2 }),
    },
    { provide: DOMAIN_HOSTING, useClass: ManualDomainHosting },
  ],
})
export class DomainsModule {}
