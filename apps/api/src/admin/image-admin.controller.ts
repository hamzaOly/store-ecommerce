import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import { isUuid } from './catalog-admin.input.js';
import { parsePosition, parseUpload } from './image-admin.input.js';
import { ImageAdminService } from './image-admin.service.js';

function id(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff/catalog')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('catalog:edit')
export class ImageAdminController {
  constructor(private readonly images: ImageAdminService) {}

  @Get('products/:id/images')
  list(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.images.list(req.principal.userId, id(target));
  }

  @Post('products/:id/images')
  upload(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    const input = parseUpload(body);
    return this.images.upload(
      req.principal.userId,
      id(target),
      input.bytes,
      input.variantId,
    );
  }

  @Patch('images/:id')
  move(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.images.move(
      req.principal.userId,
      id(target),
      parsePosition(body),
    );
  }

  @Post('images/:id/reject')
  @HttpCode(200)
  reject(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.images.reject(req.principal.userId, id(target));
  }
}
