import { Controller, Get, Header, Req, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { HealthService } from './health.service';

type WithId = Request & { requestId?: string };

/**
 * Unauthenticated probes for the load balancer and uptime monitor. They return no data from the
 * database and no error detail. /health only says the process is up; /health/ready also pings the
 * database. Neither is rate limited (the global API throttle covers only /organiser, /staff, /me).
 */
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  live() {
    return this.health.live();
  }

  @Get('ready')
  async ready(
    @Req() req: WithId,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ db: 'ok' | 'down' }> {
    res.setHeader('Cache-Control', 'no-store');
    const up = await this.health.databaseUp(req.requestId);
    res.status(up ? 200 : 503);
    return { db: up ? 'ok' : 'down' };
  }
}
