import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { OrganiserManagerGuard } from '../organiser.guard';
import {
  CertificatesController,
  PublicCertificatesController,
} from './certificates.controller';
import { CertificatesService } from './certificates.service';

@Module({
  imports: [AuthModule],
  controllers: [CertificatesController, PublicCertificatesController],
  providers: [CertificatesService, OrganiserManagerGuard],
})
export class CertificatesModule {}
