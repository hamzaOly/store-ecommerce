import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { Requires } from '../authz/permissions.js';
import { StaffSessionGuard } from '../staff/staff-session.guard.js';
import {
  isUuid,
  parseCategoryCreate,
  parseCategoryPatch,
  parseProductCreate,
  parseProductPatch,
  parseProductQuery,
  parseVariantCreate,
  parseVariantPatch,
} from './catalog-admin.input.js';
import { CatalogAdminService } from './catalog-admin.service.js';

function id(value: string): string {
  if (!isUuid(value)) {
    throw new NotFoundException({ error: 'not_found' });
  }
  return value;
}

@Controller('staff/catalog')
@UseGuards(StaffSessionGuard, PermissionGuard)
@Requires('catalog:edit')
export class CatalogAdminController {
  constructor(private readonly catalog: CatalogAdminService) {}

  @Get('categories')
  categories(@Req() req: AuthorizedRequest) {
    return this.catalog.listCategories(req.principal.userId);
  }

  @Post('categories')
  createCategory(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.catalog.createCategory(
      req.principal.userId,
      parseCategoryCreate(body),
    );
  }

  @Patch('categories/:id')
  patchCategory(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.catalog.patchCategory(
      req.principal.userId,
      id(target),
      parseCategoryPatch(body),
    );
  }

  @Post('categories/:id/archive')
  @HttpCode(200)
  archiveCategory(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.setCategoryStatus(
      req.principal.userId,
      id(target),
      'ARCHIVED',
    );
  }

  @Post('categories/:id/restore')
  @HttpCode(200)
  restoreCategory(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.setCategoryStatus(
      req.principal.userId,
      id(target),
      'ACTIVE',
    );
  }

  @Get('products')
  products(
    @Req() req: AuthorizedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.catalog.listProducts(
      req.principal.userId,
      parseProductQuery(query),
    );
  }

  @Get('products/:id')
  product(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.getProduct(req.principal.userId, id(target));
  }

  @Post('products')
  createProduct(@Req() req: AuthorizedRequest, @Body() body: unknown) {
    return this.catalog.createProduct(
      req.principal.userId,
      parseProductCreate(body),
    );
  }

  @Patch('products/:id')
  patchProduct(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.catalog.patchProduct(
      req.principal.userId,
      id(target),
      parseProductPatch(body),
    );
  }

  @Post('products/:id/archive')
  @HttpCode(200)
  archiveProduct(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.setProductStatus(
      req.principal.userId,
      id(target),
      'ARCHIVED',
    );
  }

  @Post('products/:id/restore')
  @HttpCode(200)
  restoreProduct(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.setProductStatus(
      req.principal.userId,
      id(target),
      'ACTIVE',
    );
  }

  @Post('products/:id/publish')
  @HttpCode(200)
  publishProduct(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.publishProduct(req.principal.userId, id(target));
  }

  @Post('products/:id/variants')
  createVariant(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.catalog.createVariant(
      req.principal.userId,
      id(target),
      parseVariantCreate(body),
    );
  }

  @Patch('variants/:id')
  patchVariant(
    @Req() req: AuthorizedRequest,
    @Param('id') target: string,
    @Body() body: unknown,
  ) {
    return this.catalog.patchVariant(
      req.principal.userId,
      id(target),
      parseVariantPatch(body),
    );
  }

  @Post('variants/:id/archive')
  @HttpCode(200)
  archiveVariant(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.setVariantStatus(
      req.principal.userId,
      id(target),
      'ARCHIVED',
    );
  }

  @Post('variants/:id/restore')
  @HttpCode(200)
  restoreVariant(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.setVariantStatus(
      req.principal.userId,
      id(target),
      'ACTIVE',
    );
  }

  @Delete('products/:id')
  eraseProduct(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.eraseProduct(req.principal.userId, id(target));
  }

  @Delete('variants/:id')
  eraseVariant(@Req() req: AuthorizedRequest, @Param('id') target: string) {
    return this.catalog.eraseVariant(req.principal.userId, id(target));
  }
}
