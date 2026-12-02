import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Res,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { LIVE_CATEGORIES } from '../catalog/catalog.service.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  IMAGE_STORE,
  ImagesUnavailableError,
  isImageKey,
  type ImageStore,
} from './image-store.js';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('catalog/products')
export class PublicImagesController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IMAGE_STORE) private readonly store: ImageStore,
  ) {}

  @Get(':slug/images/:imageId')
  async image(
    @Param('slug') slug: string,
    @Param('imageId') imageId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    if (!SLUG.test(slug) || !UUID.test(imageId)) {
      throw new NotFoundException({ error: 'not_found' });
    }
    const rows = await runAsActor(this.prisma.client, null, (tx) =>
      tx.$queryRaw<{ key: string }[]>(
        Prisma.sql`WITH RECURSIVE ${LIVE_CATEGORIES}
          SELECT i.object_key AS key
            FROM app.product_images i
            JOIN app.products p ON p.id = i.product_id
            JOIN live_categories l ON l.id = p.category_id
           WHERE p.slug = ${slug} AND p.status = 'ACTIVE'
             AND i.id = ${imageId}::uuid AND i.scan_status = 'CLEAN'`,
      ),
    );
    if (rows.length === 0 || !isImageKey(rows[0].key)) {
      throw new NotFoundException({ error: 'not_found' });
    }
    let bytes: Buffer | null;
    try {
      bytes = await this.store.get(rows[0].key);
    } catch (error) {
      if (error instanceof ImagesUnavailableError) {
        throw new ServiceUnavailableException({ error: 'images_unavailable' });
      }
      throw error;
    }
    if (bytes === null) {
      throw new NotFoundException({ error: 'not_found' });
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return new StreamableFile(bytes, {
      type: rows[0].key.endsWith('.png') ? 'image/png' : 'image/jpeg',
    });
  }
}
