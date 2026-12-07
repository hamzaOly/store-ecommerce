import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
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
import { Requires, RequiresAny } from '../authz/permissions.js';
import { referenceOf } from '../orders/reference.js';
import { ActorRateLimitGuard } from '../ratelimit/actor-rate-limit.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  parseExecution,
  parseNoBody,
  parseRefundPolicy,
  parseRefundQuery,
  parseRefundRequest,
} from './refunds.input.js';
import { RefundsService } from './refunds.service.js';

const REFUND_READERS = [
  'refunds:approve',
  'refunds:approve_large',
  'refunds:execute',
] as const;

function idOf(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff')
@UseGuards(StaffSessionGuard, PermissionGuard, ActorRateLimitGuard)
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post('orders/:reference/refunds')
  @RateLimit('finance_write')
  @Requires('refunds:request')
  async request(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.refunds.request(
      req.principal.userId,
      referenceOf(reference),
      parseRefundRequest(body),
    );
    res.status(result.replayed ? 200 : 201);
    if (!REFUND_READERS.some((p) => req.permissions.has(p))) {
      return {
        replayed: result.replayed,
        refund: { id: result.refund.id, status: result.refund.status },
      };
    }
    return result;
  }

  @Get('orders/:reference/refunds')
  @RequiresAny(...REFUND_READERS)
  forOrder(
    @Req() req: AuthorizedRequest,
    @Param('reference') reference: string,
  ) {
    return this.refunds.forOrder(req.principal.userId, referenceOf(reference));
  }

  @Get('refunds')
  @RequiresAny(...REFUND_READERS)
  list(@Req() req: AuthorizedRequest, @Query() query: Record<string, unknown>) {
    return this.refunds.list(req.principal.userId, parseRefundQuery(query));
  }

  @Get('late-payments')
  @Requires('refunds:execute')
  lateReturns(@Req() req: AuthorizedRequest) {
    return this.refunds.lateReturns(req.principal.userId);
  }

  @Post('refunds/:id/finance-approval')
  @RateLimit('finance_write')
  @Requires('refunds:approve')
  @HttpCode(HttpStatus.OK)
  financeApproval(
    @Req() req: AuthorizedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parseNoBody(body);
    return this.refunds.approve(req.principal.userId, idOf(id), 'FINANCE');
  }

  @Post('refunds/:id/owner-approval')
  @RateLimit('finance_write')
  @Requires('refunds:approve_large')
  @HttpCode(HttpStatus.OK)
  ownerApproval(
    @Req() req: AuthorizedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parseNoBody(body);
    return this.refunds.approve(req.principal.userId, idOf(id), 'OWNER');
  }

  @Post('refunds/:id/executions')
  @RateLimit('finance_write')
  @Requires('refunds:execute')
  @HttpCode(HttpStatus.OK)
  execute(
    @Req() req: AuthorizedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.refunds.execute(
      req.principal.userId,
      idOf(id),
      parseExecution(body),
    );
  }

  @Get('refunds/:id/executions/:execution/proof')
  @Requires('refunds:execute')
  async proof(
    @Req() req: AuthorizedRequest,
    @Param('id') id: string,
    @Param('execution') execution: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.refunds.proofFile(
      req.principal.userId,
      idOf(id),
      idOf(execution),
    );
    res.setHeader('Content-Disposition', 'inline');
    return new StreamableFile(file.bytes, { type: file.mediaType });
  }

  @Get('config/refund-policy')
  @Requires('config:edit')
  policies(@Req() req: AuthorizedRequest) {
    return this.refunds.policies(req.principal.userId);
  }

  @Post('config/refund-policy')
  @RateLimit('finance_write')
  @Requires('config:edit')
  createPolicy(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.refunds.createPolicy(
      req.principal.userId,
      parseRefundPolicy(body),
    );
  }
}
