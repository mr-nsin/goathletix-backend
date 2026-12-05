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
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
