import { IsBoolean } from 'class-validator';

export class UpdateAiAgentSettingsDto {
  @IsBoolean()
  enabled: boolean;
}
