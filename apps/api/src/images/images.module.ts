import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import {
  IMAGE_SCANNER,
  IMAGE_STORE,
  imageStoreFromEnv,
  StructuralScanner,
} from './image-store.js';
import { PublicImagesController } from './public-images.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [PublicImagesController],
  providers: [
    { provide: IMAGE_STORE, useFactory: () => imageStoreFromEnv(process.env) },
    { provide: IMAGE_SCANNER, useClass: StructuralScanner },
  ],
  exports: [IMAGE_STORE, IMAGE_SCANNER],
})
export class ImagesModule {}
