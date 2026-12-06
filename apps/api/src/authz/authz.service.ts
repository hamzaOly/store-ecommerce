import { Injectable } from '@nestjs/common';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Permission } from './permissions.js';

@Injectable()
export class AuthzService {
  constructor(private readonly prisma: PrismaService) {}

  async permissionsFor(userId: string): Promise<Set<Permission>> {
    const rows = await runAsActor(
      this.prisma.client,
      userId,
      (tx) =>
        tx.$queryRaw<{ code: Permission }[]>`
        SELECT DISTINCT p.code
          FROM app.user_roles ur
          JOIN app.users u ON u.id = ur.user_id
          JOIN app.roles r ON r.id = ur.role_id
          JOIN app.role_family_permissions fp ON fp.family = r.family
          JOIN app.permissions p ON p.id = fp.permission_id
         WHERE ur.user_id = ${userId}::uuid AND ur.revoked_at IS NULL
           AND u.status = 'ACTIVE' AND u.kind = 'STAFF'
         ORDER BY p.code`,
    );
    return new Set(rows.map((r) => r.code));
  }

  async familiesFor(userId: string): Promise<string[]> {
    const rows = await runAsActor(
      this.prisma.client,
      userId,
      (tx) =>
        tx.$queryRaw<{ family: string }[]>`
        SELECT DISTINCT r.family::text AS family
          FROM app.user_roles ur
          JOIN app.users u ON u.id = ur.user_id
          JOIN app.roles r ON r.id = ur.role_id
         WHERE ur.user_id = ${userId}::uuid AND ur.revoked_at IS NULL
           AND u.status = 'ACTIVE' AND u.kind = 'STAFF'
         ORDER BY 1`,
    );
    return rows.map((r) => r.family);
  }
}
