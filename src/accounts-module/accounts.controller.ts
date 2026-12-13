import {
  Controller,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  ForbiddenException,
  UseInterceptors,
  ClassSerializerInterceptor,
  Get,
  Query,
  Res,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { ListAccountDto } from './dto/list-account.dto';
import { AccountActivityQueryDto } from './dto/account-activity-query.dto';
import * as successResponse from '../common/utils/success-response';
import { Account } from './entities/account.entity';
import { AccountStats } from './dto/account-stats.dto';
import { LoginDto } from './dto/login.dto';
import type { Request, Response } from 'express';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { PermissionName } from 'src/roles-module/permission.enum';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';

@UseInterceptors(ClassSerializerInterceptor)
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Get(':id/activity')
  async getActivity(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: AccountActivityQueryDto,
  ): Promise<
    successResponse.SuccessResponse<{
      imports: any[];
      exports: any[];
      requests: any[];
      returns: any[];
      constructionSites: any[];
      counts: Record<
        'imports' | 'exports' | 'requests' | 'returns' | 'constructionSites',
        number
      >;
    }>
  > {
    return this.accountsService.getAccountActivity(id, query.type);
  }

  @Post('login')
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<successResponse.SuccessResponse<{ account: Account; token: string }>> {
    const result = await this.accountsService.login(loginDto);

    res.cookie('access_token', result.data.token, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
    });

    return result;
  }

  // ── NEW: Check authentication status from cookie ──
  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMe(
    @Req() req: Request,
  ): successResponse.SuccessResponse<{ account: Account; token: string }> {
    return {
      data: {
        account: req['user'] as Account,
        token: req['token'] as string,
      },
      message: 'Authentifié avec succès',
    };
  }

  @Post()
  create(
    @Body() createAccountDto: CreateAccountDto,
  ): Promise<successResponse.SuccessResponse<Account>> {
    return this.accountsService.create(createAccountDto);
  }

  @Post('list')
  @UseGuards(JwtAuthGuard)
  findFiltered(
    @Body() listAccountDto: ListAccountDto,
    @Req() req: Request,
  ): Promise<
    successResponse.SuccessResponse<{
      items: Account[];
      total: number;
      page: number;
      pageSize: number;
    }>
  > {
    const currentAccountId = (req['user'] as Account | undefined)?.id;
    return this.accountsService.findFiltered(listAccountDto, currentAccountId);
  }

  @Get('stats')
  getStats(): Promise<successResponse.SuccessResponse<AccountStats>> {
    return this.accountsService.getStats();
  }

  @Patch(':id/accept')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_PENDING_ACCOUNT)
  accept(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<successResponse.SuccessResponse<Account>> {
    return this.accountsService.accept(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_CONFIRMED_ACCOUNT)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateAccountDto: UpdateAccountDto,
    @Req() req: Request,
  ): Promise<successResponse.SuccessResponse<Account>> {
    const requester = req['user'] as Account;

    // Even with UPDATE_CONFIRMED_ACCOUNT, an account may not edit itself.
    if (requester.id === id) {
      throw new ForbiddenException(
        'Vous ne pouvez pas modifier les détails de votre propre compte.',
      );
    }

    return this.accountsService.update(id, updateAccountDto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<successResponse.SuccessResponse<null>> {
    const requester = req['user'] as Account;

    if (requester.id === id) {
      throw new ForbiddenException(
        'Vous ne pouvez pas supprimer votre propre compte.',
      );
    }

    return this.accountsService.remove(id);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<successResponse.SuccessResponse<Account>> {
    return this.accountsService.findOne(id);
  }

  @Post('logout')
  async logout(
    @Res({ passthrough: true }) res: Response,
  ): Promise<successResponse.SuccessResponse<null>> {
    res.clearCookie('access_token', {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
    });
    return {
      data: null,
      message: 'Déconnexion réussie',
    };
  }
}
