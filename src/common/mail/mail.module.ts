import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { NotifyService } from './notify.service';

@Global()
@Module({
  providers: [MailService, NotifyService],
  exports: [MailService, NotifyService],
})
export class MailModule {}
