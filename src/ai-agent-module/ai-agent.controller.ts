import { Body, Controller, Get, Patch } from '@nestjs/common';
import { AiAgentService } from './ai-agent.service';
import { UpdateAiAgentSettingsDto } from './dto/update-ai-agent-settings.dto';
import { AiAgentSettings } from './entities/ai-agent-settings.entity';
import { SuccessResponse } from '../common/utils/success-response';

@Controller('ai-agent')
export class AiAgentController {
  constructor(private readonly aiAgentService: AiAgentService) {}

  @Get('settings')
  getSettings(): Promise<SuccessResponse<AiAgentSettings>> {
    return this.aiAgentService.getSettings();
  }

  @Patch('settings')
  updateSettings(
    @Body() updateAiAgentSettingsDto: UpdateAiAgentSettingsDto,
  ): Promise<SuccessResponse<AiAgentSettings>> {
    return this.aiAgentService.updateSettings(updateAiAgentSettingsDto);
  }
}
