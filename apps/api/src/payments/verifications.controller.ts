import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { isUuid } from '../admin/catalog-admin.input.js';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { referenceOf } from '../orders/reference.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseVerification } from './verifications.input.js';
import { VerificationsService } from './verifications.service.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';

@Controller('staff/finance/orders/:reference/verifications')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
export class VerificationsController {
  constructor(private readonly verifications: VerificationsService) {}

  @Post()
  @RateLimit('finance_write')
  @Requires('payments:verify')
  async verify(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.verifications.verify(
      req.principal.userId,
      referenceOf(reference),
      parseVerification(body),
    );
    res.status(result.replayed ? 200 : 201);
    return result;
  }

  @Get()
  @Requires('orders:read_unpaid')
  list(@Req() req: AuthorizedRequest, @Param('reference') reference: string) {
    return this.verifications.list(
      req.principal.userId,
      referenceOf(reference),
    );
  }

  @Get(':id/evidence')
  @Requires('orders:read_unpaid')
  async evidence(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    if (!isUuid(id)) {
      throw new NotFoundException({ error: 'not_found' });
    }
    const file = await this.verifications.evidenceFile(
      req.principal.userId,
      referenceOf(reference),
      id,
    );
    res.setHeader('Content-Disposition', 'inline');
    return new StreamableFile(file.bytes, { type: file.mediaType });
  }
}
