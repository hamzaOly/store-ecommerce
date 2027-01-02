import { Controller, Get, Header, Inject } from '@nestjs/common';
import { PAYPAL_CLIENT, type PayPalClient } from './paypal.client.js';

export type StoreOptions = { googleClientId: string | null; paypal: boolean };

@Controller('store-options')
export class StoreOptionsController {
  constructor(
    @Inject(PAYPAL_CLIENT) private readonly paypal: PayPalClient | null,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  read(): StoreOptions {
    const google = process.env.GOOGLE_CLIENT_ID ?? '';
    return {
      googleClientId: google === '' ? null : google,
      paypal: this.paypal !== null,
    };
  }
}
