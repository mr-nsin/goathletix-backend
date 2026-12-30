import { Module } from '@nestjs/common';
import { ReachModule } from './organiser/reach.module';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { SupabaseModule } from './supabase/supabase.module';
import { EventsModule } from './events/events.module';
import { TaxonomyModule } from './taxonomy/taxonomy.module';
import { AuthModule } from './auth/auth.module';
import { RegistrationsModule } from './registrations/registrations.module';
import { OrganiserModule } from './organiser/organiser.module';
import { EventConfigModule } from './organiser/event-config/event-config.module';
import { WaiversModule } from './organiser/waivers/waivers.module';
import { CertificatesModule } from './organiser/certificates/certificates.module';
import { CommunicationsModule } from './organiser/communications/communications.module';
import { VerificationModule } from './organiser/verification/verification.module';
import { RegistrationsAdminModule } from './organiser/registrations-admin/registrations-admin.module';
import { AuditLogModule } from './organiser/audit/audit-log.module';
import { TicketTypesModule } from './organiser/ticket-types/ticket-types.module';
import { ParticipantsAdminModule } from './organiser/participants-admin/participants-admin.module';
import { TeamModule } from './organiser/team/team.module';
import { EventDayModule } from './organiser/event-day/event-day.module';
import { StaffModule } from './staff/staff.module';
import { PublicThrottleModule } from './common/throttle/public-throttle.module';
import { ApiThrottleGuard } from './common/throttle/api-throttle.guard';
import { AuditInterceptor } from './common/audit/audit.interceptor';
import { HealthModule } from './health/health.module';
import { GrowthModule } from './organiser/growth/growth.module';
import { WorkspaceModule } from './organiser/workspace/workspace.module';
import { CompetitionsModule } from './organiser/competitions/competitions.module';
import { PlatformModule } from './organiser/platform/platform.module';
import { DomainsModule } from './organiser/domains/domains.module';
import { PublicPageModule } from './organiser/public-page/public-page.module';
import { SellerModule } from './seller/seller.module';
import { PublicHelpModule } from './public-help/public-help.module';
import { PublicApiModule } from './public-api/public-api.module';
import { PrivacyModule } from './privacy/privacy.module';
import { EntryModule } from './organiser/entry/entry.module';
import { QuestionsModule } from './organiser/questions/questions.module';
import { SurveysModule } from './organiser/surveys/surveys.module';
import { PublicFormsModule } from './organiser/public-forms/public-forms.module';

import { MailModule } from './common/mail/mail.module';
import { PaymentsModule } from './payments/payments.module';
import { UploadsModule } from './uploads/uploads.module';
import { HelpModule } from './organiser/help/help.module';
import { NotificationsModule } from './organiser/notifications/notifications.module';
import { DiscountsModule } from './organiser/discounts/discounts.module';
import { VirtualModule } from './organiser/virtual/virtual.module';
import { ParticipantSelfServiceModule } from './participant-hub/participant-hub.module';

@Module({
  imports: [
    MailModule,
    PaymentsModule,
    UploadsModule,
    DiscountsModule,
    VirtualModule,
    ParticipantSelfServiceModule,
    HealthModule,
    ReachModule,
    HelpModule,
    NotificationsModule,
    GrowthModule,
    WorkspaceModule,
    CompetitionsModule,
    PlatformModule,
    DomainsModule,
    PublicPageModule,
    SellerModule,
    SurveysModule,
    PublicFormsModule,
    PublicHelpModule,
    PrivacyModule,
    PublicApiModule,
    QuestionsModule,
    EntryModule,
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    SupabaseModule,
    EventsModule,
    TaxonomyModule,
    AuthModule,
    RegistrationsModule,
    OrganiserModule,
    EventConfigModule,
    WaiversModule,
    CertificatesModule,
    CommunicationsModule,
    VerificationModule,
    RegistrationsAdminModule,
    AuditLogModule,
    TicketTypesModule,
    ParticipantsAdminModule,
    TeamModule,
    EventDayModule,
    StaffModule,
    PublicThrottleModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Global backstops. Guards run before controller guards; the interceptor runs after them.
    { provide: APP_GUARD, useClass: ApiThrottleGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
