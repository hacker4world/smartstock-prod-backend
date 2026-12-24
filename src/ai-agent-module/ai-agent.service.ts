import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiAgentSettings } from './entities/ai-agent-settings.entity';
import { UpdateAiAgentSettingsDto } from './dto/update-ai-agent-settings.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';

const SETTINGS_ID = 1;

@Injectable()
export class AiAgentService {
  constructor(
    @InjectRepository(AiAgentSettings)
    private readonly aiAgentSettingsRepository: Repository<AiAgentSettings>,
  ) {}

  async getSettings(): Promise<SuccessResponse<AiAgentSettings>> {
    const settings = await this.getOrCreateSettings();
    return successResponse(
      settings,
      'Paramètres de l’agent IA récupérés avec succès',
    );
  }

  async updateSettings(
    updateAiAgentSettingsDto: UpdateAiAgentSettingsDto,
  ): Promise<SuccessResponse<AiAgentSettings>> {
    const settings = await this.getOrCreateSettings();
    settings.enabled = updateAiAgentSettingsDto.enabled;
    const savedSettings = await this.aiAgentSettingsRepository.save(settings);

    return successResponse(
      savedSettings,
      savedSettings.enabled
        ? 'Agent IA activé avec succès'
        : 'Agent IA désactivé avec succès',
    );
  }

  private async getOrCreateSettings(): Promise<AiAgentSettings> {
    let settings = await this.aiAgentSettingsRepository.findOne({
      where: { id: SETTINGS_ID },
    });

    if (!settings) {
      settings = this.aiAgentSettingsRepository.create({
        id: SETTINGS_ID,
        enabled: true,
      });
      settings = await this.aiAgentSettingsRepository.save(settings);
    }

    return settings;
  }
}
