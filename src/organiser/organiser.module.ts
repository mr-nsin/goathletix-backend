import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrganiserController } from './organiser.controller';
import { OrganiserManagerGuard } from './organiser.guard';
import { OrganiserService } from './organiser.service';

@Module({
  imports: [AuthModule],
  controllers: [OrganiserController],
  providers: [OrganiserService, OrganiserManagerGuard],
  exports: [OrganiserManagerGuard],
})
export class OrganiserModule {}
