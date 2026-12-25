import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AiAgentSettings } from './entities/ai-agent-settings.entity';
import { AiDocument } from './entities/ai-document.entity';
import { AiSkill } from './entities/ai-skill.entity';
import { AiAgentController } from './ai-agent.controller';
import { AiAgentService } from './ai-agent.service';
import { AiDocumentsController } from './ai-documents.controller';
import { AiDocumentsService } from './ai-documents.service';
import { AiSkillsController } from './ai-skills.controller';
import { AiSkillsService } from './ai-skills.service';

@Module({
  imports: [TypeOrmModule.forFeature([AiAgentSettings, AiSkill, AiDocument])],
  controllers: [AiAgentController, AiSkillsController, AiDocumentsController],
  providers: [
    AiAgentService,
    AiSkillsService,
    AiDocumentsService,
    JwtAuthGuard,
  ],
  exports: [AiAgentService, AiSkillsService, AiDocumentsService],
})
export class AiAgentModule {}
