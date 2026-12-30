import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import { PublicPageController } from './public-page.controller';
import { PublicPageService } from './public-page.service';

@Module({
  imports: [AuthModule],
  controllers: [PublicPageController],
  providers: [PublicPageService, OrganiserManagerGuard],
})
export class PublicPageModule {}
