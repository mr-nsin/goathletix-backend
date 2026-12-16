import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { TicketTypesController } from './ticket-types.controller';
import { TicketTypesService } from './ticket-types.service';

@Module({
  imports: [AuthModule],
  controllers: [TicketTypesController],
  providers: [TicketTypesService, OrganiserManagerGuard],
})
export class TicketTypesModule {}
