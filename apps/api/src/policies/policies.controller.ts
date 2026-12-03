import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseOrderPolicy, parsePaymentPolicy } from './policies.input.js';
import { PoliciesService } from './policies.service.js';

@Controller('staff/config')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('config:edit')
export class PoliciesController {
  constructor(private readonly policies: PoliciesService) {}

  @Get('order-policy')
  orders(@Req() req: AuthorizedRequest) {
    return this.policies.orderPolicies(req.principal.userId);
  }

  @Post('order-policy')
  createOrder(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.policies.createOrderPolicy(
      req.principal.userId,
      parseOrderPolicy(body),
    );
  }

  @Get('payment-policy')
  payments(@Req() req: AuthorizedRequest) {
    return this.policies.paymentPolicies(req.principal.userId);
  }

  @Post('payment-policy')
  createPayment(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.policies.createPaymentPolicy(
      req.principal.userId,
      parsePaymentPolicy(body),
    );
  }
}
