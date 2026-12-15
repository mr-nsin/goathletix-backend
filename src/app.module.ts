import { Module } from '@nestjs/common';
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

@Module({
  imports: [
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
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
