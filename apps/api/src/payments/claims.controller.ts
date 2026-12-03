import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { parseClaim, parseInstructions } from './claims.input.js';
import { ClaimsService } from './claims.service.js';

@Controller('staff/finance/orders/:reference')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('orders:read_unpaid')
export class ClaimsController {
  constructor(private readonly claims: ClaimsService) {}

  @Post('instructions-sent')
  @HttpCode(HttpStatus.OK)
  instructions(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
  ) {
    return this.claims.instructions(
      req.principal.userId,
      referenceOf(reference),
      parseInstructions(body).walletCode,
    );
  }

  @Post('claims')
  record(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
  ) {
    return this.claims.record(
      req.principal.userId,
      referenceOf(reference),
      parseClaim(body),
    );
  }

  @Get('claims')
  list(@Req() req: AuthorizedRequest, @Param('reference') reference: string) {
    return this.claims.list(req.principal.userId, referenceOf(reference));
  }

  @Get('claims/:claimId/receipt')
  async receipt(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Param('claimId') claimId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    if (!isUuid(claimId)) {
      throw new NotFoundException({ error: 'not_found' });
    }
    const file = await this.claims.receipt(
      req.principal.userId,
      referenceOf(reference),
      claimId,
    );
    res.setHeader('Content-Disposition', 'inline');
    return new StreamableFile(file.bytes, { type: file.mediaType });
  }
}
