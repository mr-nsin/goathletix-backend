import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  SupabaseAuthGuard,
  type AuthUser,
} from '../../auth/supabase-auth.guard';
import { OrganiserManagerGuard } from '../organiser.guard';
import { RequirePermission } from '../permissions';
import {
  CreateTaskDto,
  ListTasksQueryDto,
  TemplateTasksDto,
  UpdateTaskDto,
} from './dto/workspace.dto';
import { TasksService } from './tasks.service';

@Controller('organiser/:organizerId/tasks')
@UseGuards(SupabaseAuthGuard, OrganiserManagerGuard)
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @RequirePermission('events.read')
  list(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Query() query: ListTasksQueryDto,
  ) {
    return this.tasks.list(organizerId, query);
  }

  @Post()
  @RequirePermission('events.write')
  create(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTaskDto,
  ) {
    return this.tasks.create(organizerId, user.id, dto);
  }

  @Post('template')
  @RequirePermission('events.write')
  template(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TemplateTasksDto,
  ) {
    return this.tasks.addTemplate(organizerId, user.id, dto.eventId, dto.pack);
  }

  @Patch(':taskId')
  @RequirePermission('events.write')
  update(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasks.update(organizerId, taskId, dto);
  }

  @Delete(':taskId')
  @RequirePermission('events.write')
  remove(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
  ) {
    return this.tasks.remove(organizerId, taskId);
  }
}
