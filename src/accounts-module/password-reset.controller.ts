import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { PasswordResetService } from './password-reset.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ListPasswordResetRequestsDto } from './dto/list-password-reset-requests.dto';
import { PasswordResetRequest } from './entities/password-reset-request.entity';
import * as successResponse from '../common/utils/success-response';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from 'src/roles-module/permission.enum';

@UseInterceptors(ClassSerializerInterceptor)
@Controller('password-reset-requests')
export class PasswordResetController {
  constructor(private readonly passwordResetService: PasswordResetService) {}

  /**
   * Public forgot-password endpoint. Creates a reset request for the account
   * matching the given username. Rate-limited to one request per 30 minutes.
   */
  @Post()
  createRequest(
    @Body() dto: ForgotPasswordDto,
  ): Promise<successResponse.SuccessResponse<PasswordResetRequest>> {
    return this.passwordResetService.createRequest(dto);
  }

  /**
   * Change the password of the account linked to a valid, non-expired reset
   * request. Invalidates every request for that account afterwards.
   */
  @Post('change-password')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CONFIRM_PASSWORD_RESET_REQUEST)
  changePassword(
    @Body() dto: ChangePasswordDto,
  ): Promise<successResponse.SuccessResponse<null>> {
    return this.passwordResetService.changePassword(dto);
  }

  @Post('list')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.ACCESS_PASSWORD_RESET_REQUESTS_PAGE)
  findAll(
    @Body() dto: ListPasswordResetRequestsDto,
  ): Promise<
    successResponse.SuccessResponse<{
      items: PasswordResetRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    return this.passwordResetService.findAll(dto);
  }

  @Patch(':id/deny')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DENY_PASSWORD_RESET_REQUEST)
  deny(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<successResponse.SuccessResponse<PasswordResetRequest>> {
    return this.passwordResetService.deny(id);
  }
}
