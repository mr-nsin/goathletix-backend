import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthUser } from '../auth/supabase-auth.guard';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { OrganiserManagerGuard } from '../organiser/organiser.guard';
import { RequirePermission } from '../organiser/permissions';
import { MAX_IMAGE_BYTES } from './image';
import { UploadsService, type UploadedImage } from './uploads.service';

const image = () =>
  FileInterceptor('file', {
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
  });

@Controller('organiser/:organizerId')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class OrganiserUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @RequirePermission('events.write')
  @Post('uploads/:kind')
  @UseInterceptors(image())
  upload(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('kind') kind: string,
    @UploadedFile() file: UploadedImage,
  ) {
    return this.uploads.organiserImage(organizerId, kind, file);
  }

  @RequirePermission('participants.write')
  @Get('events/:eventId/registrations/:ticketId/id-proof')
  @Header('Cache-Control', 'no-store')
  idProof(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.uploads.idProofForOrganiser(
      organizerId,
      eventId,
      ticketId,
      user.id,
    );
  }

  @RequirePermission('participants.read')
  @Get('events/:eventId/registrations/:ticketId/photo')
  photo(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.uploads.participantPhotoForOrganiser(
      organizerId,
      eventId,
      ticketId,
    );
  }
}

/** Public: the ID document chosen during checkout, for events that ask for one. */
@Controller('events/:eventId/id-proof')
@UseGuards(PublicThrottleGuard)
export class IdProofUploadController {
  constructor(private readonly uploads: UploadsService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(image())
  upload(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @UploadedFile() file: UploadedImage,
  ) {
    return this.uploads.idProof(eventId, file);
  }
}

@Controller('guest/tickets/:token/photo')
@UseGuards(PublicThrottleGuard)
export class GuestPhotoController {
  constructor(private readonly uploads: UploadsService) {}

  @Get()
  get(@Param('token') token: string) {
    return this.uploads.participantPhotoByToken(token);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(image())
  upload(@Param('token') token: string, @UploadedFile() file: UploadedImage) {
    return this.uploads.participantPhoto(token, file);
  }
}
