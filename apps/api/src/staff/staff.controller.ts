import {
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { fields, invalid, locale, text } from '../auth/body.js';
import { clearOptions, cookieOptions, readCookie } from '../auth/cookies.js';
import type { AuthedRequest } from '../auth/customer-session.guard.js';
import { SESSION_POLICY } from '../auth/session-policy.js';
import { SessionService } from '../auth/session.service.js';
import {
  PermissionGuard,
  type AuthorizedRequest,
} from '../authz/permission.guard.js';
import { AuthzService } from '../authz/authz.service.js';
import { Requires } from '../authz/permissions.js';
import {
  InviteCodeError,
  InviteError,
  LoginNameError,
  LoginNameTakenError,
  StaffAuthService,
  StaffForbiddenError,
  StaffNotFoundError,
  WeakPasswordError,
} from './staff-auth.service.js';
import { PasswordBusyError } from './password-gate.js';
import { StaffSessionGuard } from './staff-session.guard.js';
import { RateLimit } from '../ratelimit/rate-limits.js';
import { clientAddress } from '../net/client-address.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF = SESSION_POLICY.STAFF;

function network(req: Request): string {
  return clientAddress(req);
}

function failure(error: unknown): never {
  if (error instanceof PasswordBusyError) {
    throw new ServiceUnavailableException({ error: 'try_later' });
  }
  if (error instanceof InviteError) {
    throw new HttpException(
      { error: 'invalid_invite' },
      HttpStatus.UNAUTHORIZED,
    );
  }
  if (error instanceof InviteCodeError) {
    throw new HttpException({ error: 'invalid_code' }, HttpStatus.UNAUTHORIZED);
  }
  if (error instanceof WeakPasswordError) {
    throw new HttpException(
      { error: 'weak_password', reason: error.message },
      HttpStatus.BAD_REQUEST,
    );
  }
  if (error instanceof LoginNameError) {
    throw invalid();
  }
  if (error instanceof LoginNameTakenError) {
    throw new HttpException({ error: 'login_name_taken' }, HttpStatus.CONFLICT);
  }
  if (error instanceof StaffForbiddenError) {
    throw new ForbiddenException({ error: 'forbidden' });
  }
  if (error instanceof StaffNotFoundError) {
    throw new NotFoundException({ error: 'not_found' });
  }
  throw error;
}

@Controller('staff')
export class StaffController {
  constructor(
    private readonly staff: StaffAuthService,
    private readonly sessions: SessionService,
    private readonly authz: AuthzService,
  ) {}

  @Post('auth/sign-in')
  @RateLimit('staff_sign_in')
  @HttpCode(HttpStatus.OK)
  async signIn(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ signedIn: true }> {
    const body = fields(req.body, ['login', 'password', 'code']);
    const userId = await this.staff
      .signIn({
        login: text(body, 'login', 64),
        password: text(body, 'password', 512),
        code: text(body, 'code', 32),
        network: network(req),
      })
      .catch(failure);
    if (userId === null) {
      throw new HttpException(
        { error: 'sign_in_failed' },
        HttpStatus.UNAUTHORIZED,
      );
    }
    const issued = await this.sessions.create({
      userId,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: network(req),
      replacing: readCookie(req, STAFF.cookie) ?? null,
    });
    res.cookie(
      STAFF.cookie,
      issued.token,
      cookieOptions(STAFF.sameSite, issued.expiresAt.getTime() - Date.now()),
    );
    return { signedIn: true };
  }

  @Post('auth/step-up')
  @RateLimit('staff_step_up')
  @HttpCode(HttpStatus.OK)
  @UseGuards(StaffSessionGuard)
  async stepUp(@Req() req: AuthedRequest): Promise<{ mfaFresh: true }> {
    const body = fields(req.body, ['code']);
    if (
      !(await this.staff.stepUp(
        req.principal,
        text(body, 'code', 6),
        network(req),
      ))
    ) {
      throw new HttpException(
        { error: 'invalid_code' },
        HttpStatus.UNAUTHORIZED,
      );
    }
    return { mfaFresh: true };
  }

  @Get('auth/session')
  @UseGuards(StaffSessionGuard)
  async session(@Req() req: AuthedRequest) {
    const [roleFamilies, permissions] = await Promise.all([
      this.authz.familiesFor(req.principal.userId),
      this.authz.permissionsFor(req.principal.userId),
    ]);
    return {
      audience: req.principal.audience,
      authStrength: req.principal.strength,
      mfaFresh: req.principal.mfaFresh,
      roleFamilies,
      permissions: [...permissions],
    };
  }

  @Post('auth/sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(StaffSessionGuard)
  async signOut(
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.signOut(req.principal, network(req));
    res.clearCookie(STAFF.cookie, clearOptions(STAFF.sameSite));
  }

  @Get('auth/sessions')
  @UseGuards(StaffSessionGuard)
  list(@Req() req: AuthedRequest) {
    return this.sessions.list(req.principal);
  }

  @Post('auth/sessions/:id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(StaffSessionGuard)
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

  @Post('invites/start')
  @RateLimit('staff_invite')
  @HttpCode(HttpStatus.OK)
  start(@Req() req: Request): Promise<{ secret: string; uri: string }> {
    const body = fields(req.body, ['token']);
    return this.staff.startInvite(text(body, 'token', 64)).catch(failure);
  }

  @Post('invites/complete')
  @RateLimit('staff_invite')
  @HttpCode(HttpStatus.OK)
  async complete(@Req() req: Request): Promise<{ recoveryCodes: string[] }> {
    const body = fields(req.body, ['token', 'password', 'code']);
    const recoveryCodes = await this.staff
      .completeInvite({
        token: text(body, 'token', 64),
        password: text(body, 'password', 512),
        code: text(body, 'code', 6),
        network: network(req),
      })
      .catch(failure);
    return { recoveryCodes };
  }

  @Post('accounts')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(StaffSessionGuard, PermissionGuard)
  @Requires('staff:manage')
  createAccount(@Req() req: AuthorizedRequest) {
    const body = fields(req.body, ['loginName', 'locale']);
    return this.staff
      .createAccount(req.principal, {
        loginName: text(body, 'loginName', 32),
        locale: locale(body),
        network: network(req),
      })
      .catch(failure);
  }

  @Post('accounts/:userId/reset')
  @HttpCode(HttpStatus.OK)
  @UseGuards(StaffSessionGuard, PermissionGuard)
  @Requires('staff:manage')
  reset(@Param('userId') userId: string, @Req() req: AuthorizedRequest) {
    fields(req.body ?? {}, []);
    if (!UUID.test(userId)) {
      throw new NotFoundException({ error: 'not_found' });
    }
    return this.staff.reset(req.principal, userId, network(req)).catch(failure);
  }
}
