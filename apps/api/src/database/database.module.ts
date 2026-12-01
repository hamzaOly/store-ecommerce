import { Module } from '@nestjs/common';
import { ActorContext } from './actor-context.js';
import { PrismaService } from './prisma.service.js';

@Module({
  providers: [PrismaService, ActorContext],
  exports: [PrismaService, ActorContext],
})
export class DatabaseModule {}
