import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { HoldReleaseService } from './hold-release.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [HoldReleaseService],
  exports: [HoldReleaseService],
})
export class HoldsModule {}
