import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { SuccessResponse } from '../common/utils/success-response';
import { AiSkillsService } from './ai-skills.service';
import { CreateAiSkillDto } from './dto/create-ai-skill.dto';
import { ListAiSkillsDto } from './dto/list-ai-skills.dto';
import { UpdateAiSkillDto } from './dto/update-ai-skill.dto';
import { AiSkill } from './entities/ai-skill.entity';

@Controller('ai-agent/skills')
@UseGuards(JwtAuthGuard)
export class AiSkillsController {
  constructor(private readonly aiSkillsService: AiSkillsService) {}

  @Post()
  create(
    @Body() createAiSkillDto: CreateAiSkillDto,
  ): Promise<SuccessResponse<AiSkill>> {
    return this.aiSkillsService.create(createAiSkillDto);
  }

  @Get()
  findAll(
    @Query() query: ListAiSkillsDto,
  ): Promise<SuccessResponse<AiSkill[]>> {
    return this.aiSkillsService.findAll(query);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<AiSkill>> {
    return this.aiSkillsService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateAiSkillDto: UpdateAiSkillDto,
  ): Promise<SuccessResponse<AiSkill>> {
    return this.aiSkillsService.update(id, updateAiSkillDto);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number): Promise<SuccessResponse<null>> {
    return this.aiSkillsService.remove(id);
  }
}
