import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  IMAGE_SCANNER,
  IMAGE_STORE,
  ImagesUnavailableError,
  type ImageScanner,
  type ImageStore,
} from '../images/image-store.js';
import { ImageError, inspectImage } from '../images/image-validator.js';
import { conflict, mapError, notFound } from './errors.js';

export const MAX_IMAGES_PER_PRODUCT = 10;

export type ImageView = {
  id: string;
  productId: string;
  variantId: string | null;
  position: number;
  scanStatus: 'PENDING' | 'CLEAN' | 'REJECTED';
  createdAt: Date;
};

const IMAGE = Prisma.sql`id, product_id AS "productId", variant_id AS "variantId", position, scan_status::text AS "scanStatus", created_at AS "createdAt"`;

@Injectable()
export class ImageAdminService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IMAGE_STORE) private readonly store: ImageStore,
    @Inject(IMAGE_SCANNER) private readonly scanner: ImageScanner,
  ) {}

  async upload(
    actor: string,
    productId: string,
    bytes: Buffer,
    variantId: string | null,
  ): Promise<ImageView> {
    let inspected;
    try {
      inspected = inspectImage(bytes);
    } catch (error) {
      if (error instanceof ImageError) {
        throw new BadRequestException({
          error: 'invalid_image',
          reason: error.reason,
        });
      }
      throw error;
    }
    const verdict = await this.scanner.scan(inspected.clean);
    const key = `products/${productId}/${randomUUID()}.${inspected.kind === 'png' ? 'png' : 'jpg'}`;
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const product = await tx.$queryRaw<{ one: number }[]>`
          SELECT 1 AS one FROM app.products WHERE id = ${productId}::uuid FOR UPDATE`;
        if (product.length === 0) {
          throw notFound();
        }
        if (variantId !== null) {
          const variant = await tx.$queryRaw<{ one: number }[]>`
            SELECT 1 AS one FROM app.product_variants
             WHERE id = ${variantId}::uuid AND product_id = ${productId}::uuid`;
          if (variant.length === 0) {
            throw conflict('variant_mismatch');
          }
        }
        const stats = await tx.$queryRaw<{ n: bigint; next: number }[]>`
          SELECT count(*) AS n, coalesce(max(position) + 1, 0) AS next
            FROM app.product_images WHERE product_id = ${productId}::uuid`;
        if (Number(stats[0].n) >= MAX_IMAGES_PER_PRODUCT) {
          throw conflict('image_limit');
        }
        const rows = await tx.$queryRaw<ImageView[]>(
          Prisma.sql`INSERT INTO app.product_images (product_id, variant_id, object_key, position, scan_status)
            VALUES (${productId}::uuid, ${variantId}::uuid, ${key}, ${stats[0].next}, ${verdict}::app.image_scan_status)
            RETURNING ${IMAGE}`,
        );
        await this.store.put(key, inspected.clean);
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'product_image',
          entityId: rows[0].id,
          action: 'create',
          details: { kind: inspected.kind, scan: verdict },
        });
        return rows[0];
      });
    } catch (error) {
      if (error instanceof ImagesUnavailableError) {
        throw new ServiceUnavailableException({ error: 'images_unavailable' });
      }
      return mapError(error);
    }
  }

  list(actor: string, productId: string) {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const product = await tx.$queryRaw<{ one: number }[]>`
        SELECT 1 AS one FROM app.products WHERE id = ${productId}::uuid`;
      if (product.length === 0) {
        throw notFound();
      }
      return {
        items: await tx.$queryRaw<ImageView[]>(
          Prisma.sql`SELECT ${IMAGE} FROM app.product_images
            WHERE product_id = ${productId}::uuid ORDER BY position, created_at`,
        ),
      };
    });
  }

  async move(actor: string, imageId: string, position: number) {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const rows = await tx.$queryRaw<ImageView[]>(
          Prisma.sql`UPDATE app.product_images SET position = ${position}
            WHERE id = ${imageId}::uuid RETURNING ${IMAGE}`,
        );
        if (rows.length === 0) {
          throw notFound();
        }
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'product_image',
          entityId: imageId,
          action: 'move',
          details: { position },
        });
        return rows[0];
      });
    } catch (error) {
      return mapError(error);
    }
  }

  async reject(actor: string, imageId: string) {
    try {
      return await runAsActor(this.prisma.client, actor, async (tx) => {
        const rows = await tx.$queryRaw<ImageView[]>(
          Prisma.sql`UPDATE app.product_images SET scan_status = 'REJECTED'
            WHERE id = ${imageId}::uuid RETURNING ${IMAGE}`,
        );
        if (rows.length === 0) {
          throw notFound();
        }
        await recordAudit(tx, {
          actorId: actor,
          entityType: 'product_image',
          entityId: imageId,
          action: 'reject',
        });
        return rows[0];
      });
    } catch (error) {
      return mapError(error);
    }
  }
}
