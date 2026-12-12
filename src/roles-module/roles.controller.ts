import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  ForbiddenException,
  Req,
  UseGuards,
} from '@nestjs/common';
import { RolesService } from './roles.service';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { SuccessResponse } from '../common/utils/success-response';
import { Role } from './entities/Role.entity';
import { Account } from '../accounts-module/entities/account.entity';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { RequirePermission } from 'src/common/decorators/require-permission.decorator';
import { PermissionName } from './permission.enum';
import type { Request } from 'express';

@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.CREATE_ROLE)
  create(@Body() createRoleDto: CreateRoleDto): Promise<SuccessResponse<Role>> {
    return this.rolesService.create(createRoleDto);
  }

  @Get()
  findAll(): Promise<SuccessResponse<Role[]>> {
    return this.rolesService.findAll();
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.VIEW_ROLE)
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<Role>> {
    return this.rolesService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.UPDATE_ROLE)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateRoleDto: UpdateRoleDto,
    @Req() req: Request,
  ): Promise<SuccessResponse<Role>> {
    const requester = req['user'] as Account;

    // Even with UPDATE_ROLE, an account may not edit the role assigned to it.
    if (requester.role?.id === id) {
      throw new ForbiddenException(
        'Vous ne pouvez pas modifier votre propre rôle.',
      );
    }

    return this.rolesService.update(id, updateRoleDto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @RequirePermission(PermissionName.DELETE_ROLE)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ): Promise<SuccessResponse<null>> {
    const requester = req['user'] as Account;

    // Even with DELETE_ROLE, an account may not delete the role assigned to it.
    if (requester.role?.id === id) {
      throw new ForbiddenException(
        'Vous ne pouvez pas supprimer votre propre rôle.',
      );
    }

    return this.rolesService.remove(id);
  }
}
