import { createHash, randomBytes } from 'node:crypto';
import {
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SecurityEventService } from '../audit/security-event.service.js';
import { PhoneFormatError } from '../crypto/phone.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  CustomerIdentityService,
  IdentityRefusedError,
  type SignedIn,
} from '../identity/customer-identity.service.js';
import { IdTokenError, type SocialProvider } from '../identity/id-token.js';
import { OtpInvalidError, OtpLimitedError } from '../identity/otp.service.js';
import { fields, invalid, locale, text } from './body.js';
import { clearOptions, cookieOptions, readCookie } from './cookies.js';
import {
  CustomerSessionGuard,
  type AuthedRequest,
} from './customer-session.guard.js';
import {
  NONCE_COOKIE,
  NONCE_SECONDS,
  SESSION_POLICY,
  type Strength,
} from './session-policy.js';
import { SessionService, type Issued } from './session.service.js';
import { RateLimit } from '../ratelimit/rate-limits.js';
import { clientAddress } from '../net/client-address.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER = SESSION_POLICY.CUSTOMER;

function network(req: Request): string {
  return clientAddress(req);
}

function failure(error: unknown): never {
  if (error instanceof PhoneFormatError) {
    throw invalid();
  }
  if (error instanceof OtpLimitedError) {
    throw new HttpException(
      { error: 'try_later' },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  if (error instanceof OtpInvalidError) {
    throw new HttpException({ error: 'invalid_code' }, HttpStatus.UNAUTHORIZED);
  }
  if (error instanceof IdTokenError) {
    throw new HttpException(
      { error: 'sign_in_failed' },
      HttpStatus.UNAUTHORIZED,
    );
  }
  if (error instanceof IdentityRefusedError) {
    throw new HttpException({ error: 'sign_in_refused' }, HttpStatus.FORBIDDEN);
  }
  throw error;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly identity: CustomerIdentityService,
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventService,
  ) {}

  @Post('otp/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestCode(@Req() req: Request): Promise<{ status: string }> {
    const body = fields(req.body, ['phone', 'locale']);
    await this.identity
      .requestSignInCode(text(body, 'phone', 32), network(req), locale(body))
      .catch(failure);
    return { status: 'sent' };
  }

  @Post('otp/verify')
  @RateLimit('code_verify')
  @HttpCode(HttpStatus.OK)
  async verifyCode(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ signedIn: true }> {
    const body = fields(req.body, ['phone', 'code', 'locale']);
    const signed = await this.identity
      .signInWithPhone({
        phone: text(body, 'phone', 32),
        code: text(body, 'code', 6),
        network: network(req),
        locale: locale(body),
      })
      .catch(failure);
    await this.start(req, res, signed, 'PHONE_OTP');
    return { signedIn: true };
  }

  @Post('social/nonce')
  @RateLimit('social_sign_in')
  @HttpCode(HttpStatus.OK)
  nonce(@Res({ passthrough: true }) res: Response): { nonce: string } {
    const raw = randomBytes(32).toString('base64url');
    res.cookie(NONCE_COOKIE, raw, cookieOptions('lax', NONCE_SECONDS * 1000));
    return { nonce: createHash('sha256').update(raw, 'utf8').digest('hex') };
  }

  @Post('social/:provider')
  @RateLimit('social_sign_in')
  @HttpCode(HttpStatus.OK)
  async social(
    @Param('provider') name: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ signedIn: true }> {
    const provider: SocialProvider | undefined =
      name === 'google' ? 'GOOGLE' : name === 'apple' ? 'APPLE' : undefined;
    if (provider === undefined) {
      throw new NotFoundException();
    }
    const nonce = readCookie(req, NONCE_COOKIE);
    res.clearCookie(NONCE_COOKIE, clearOptions('lax'));
    const body = fields(req.body, ['idToken', 'locale']);
    const rejected = (reason: string) =>
      this.events.record({
        type: 'auth.token_rejected',
        severity: 'WARNING',
        network: network(req),
        reason: `${name}: ${reason}`,
      });
    if (nonce === undefined) {
      await rejected('nonce is missing');
      throw new HttpException(
        { error: 'sign_in_failed' },
        HttpStatus.UNAUTHORIZED,
      );
    }
    const signed = await this.identity
      .signInWithSocial({
        provider,
        idToken: text(body, 'idToken', 8192),
        nonce,
        network: network(req),
        locale: locale(body),
      })
      .catch(async (error: unknown) => {
        if (error instanceof IdTokenError) {
          await rejected(error.message);
        }
        return failure(error);
      });
    await this.start(req, res, signed, 'SOCIAL');
    return { signedIn: true };
  }

  @Post('phone/request')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(CustomerSessionGuard)
  async requestPhone(@Req() req: AuthedRequest): Promise<{ status: string }> {
    const body = fields(req.body, ['phone', 'locale']);
    await this.identity
      .requestPhoneVerifyCode({
        userId: req.principal.userId,
        phone: text(body, 'phone', 32),
        network: network(req),
        locale: locale(body),
      })
      .catch(failure);
    return { status: 'sent' };
  }

  @Post('phone/verify')
  @RateLimit('code_verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CustomerSessionGuard)
  async verifyPhone(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ phoneVerified: true }> {
    const body = fields(req.body, ['phone', 'code']);
    await this.identity
      .verifyPhone({
        userId: req.principal.userId,
        phone: text(body, 'phone', 32),
        code: text(body, 'code', 6),
        network: network(req),
      })
      .catch(failure);
    const strength: Strength =
      req.principal.strength === 'SOCIAL'
        ? 'SOCIAL_AND_PHONE_OTP'
        : req.principal.strength;
    const issued = await this.sessions.rotate(
      req.principal,
      strength,
      network(req),
    );
    if (issued === null) {
      throw new HttpException(
        { error: 'not_signed_in' },
        HttpStatus.UNAUTHORIZED,
      );
    }
    this.setSession(res, issued);
    return { phoneVerified: true };
  }

  @Get('session')
  @UseGuards(CustomerSessionGuard)
  async session(@Req() req: AuthedRequest): Promise<{
    audience: string;
    authStrength: string;
    phoneVerified: boolean;
  }> {
    const rows = await runAsActor(
      this.prisma.client,
      req.principal.userId,
      (tx) => tx.$queryRaw<{ verified: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM app.user_phones WHERE user_id = ${req.principal.userId}::uuid
                        AND verified_at IS NOT NULL AND removed_at IS NULL) AS verified`,
    );
    return {
      audience: req.principal.audience,
      authStrength: req.principal.strength,
      phoneVerified: rows[0].verified,
    };
  }

  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CustomerSessionGuard)
  async signOut(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.signOut(req.principal, network(req));
    res.clearCookie(CUSTOMER.cookie, clearOptions(CUSTOMER.sameSite));
  }

  @Get('sessions')
  @UseGuards(CustomerSessionGuard)
  list(@Req() req: AuthedRequest) {
    return this.sessions.list(req.principal);
  }

  @Post('sessions/:id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CustomerSessionGuard)
  async revoke(
    @Param('id') id: string,
    @Req() req: AuthedRequest,
  ): Promise<void> {
    fields(req.body ?? {}, []);
    if (
      !UUID.test(id) ||
      !(await this.sessions.revoke(req.principal, id, network(req)))
    ) {
      throw new NotFoundException({ error: 'not_found' });
    }
  }

  private async start(
    req: Request,
    res: Response,
    signed: SignedIn,
    strength: Strength,
  ): Promise<void> {
    const issued = await this.sessions.create({
      userId: signed.userId,
      audience: 'CUSTOMER',
      strength,
      network: network(req),
      replacing: readCookie(req, CUSTOMER.cookie) ?? null,
    });
    this.setSession(res, issued);
  }

  private setSession(res: Response, issued: Issued): void {
    res.cookie(
      CUSTOMER.cookie,
      issued.token,
      cookieOptions(CUSTOMER.sameSite, issued.expiresAt.getTime() - Date.now()),
    );
  }
}
