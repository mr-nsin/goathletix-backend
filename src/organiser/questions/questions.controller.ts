import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { IsIn } from 'class-validator';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import { QuestionsInboxService } from './questions.service';

export class QuestionStatusDto {
  @IsIn(['open', 'answered']) status!: 'open' | 'answered';
}

/** Questions carry a name and an email, so they need the same permissions as participants. */
@Controller('organiser/:organizerId/questions')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class QuestionsController {
  constructor(private readonly inbox: QuestionsInboxService) {}

  @Get()
  @RequirePermission('participants.read')
  @Header('Cache-Control', 'no-store')
  list(@Param('organizerId', ParseUUIDPipe) organizerId: string) {
    return this.inbox.list(organizerId);
  }

  @Patch(':questionId')
  @RequirePermission('participants.write')
  setStatus(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: QuestionStatusDto,
  ) {
    return this.inbox.setStatus(organizerId, user.id, questionId, dto.status);
  }
}
