import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { parseQuickProduct } from './quick-product.input.js';
import { QuickProductService } from './quick-product.service.js';

@Controller('staff/catalog')
@UseGuards(StaffSessionGuard, PermissionGuard)
export class QuickProductController {
  constructor(private readonly quick: QuickProductService) {}

  @Post('quick-products')
  @Requires('catalog:edit', 'prices:edit')
  async create(
    @Req() req: AuthorizedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.quick.create(
      req.principal.userId,
      req.permissions.has('stock:move'),
      parseQuickProduct(body),
    );
    res.status(result.replayed ? 200 : 201);
    return result;
  }
}
