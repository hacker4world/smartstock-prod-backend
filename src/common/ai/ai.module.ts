import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AI_CONFIG, loadAiConfig } from './ai.config';
import { AiClientService } from './ai-client.service';
import { AiChatLoggerService } from './ai-logger.service';
import { AiConversationCacheService } from './ai-conversation-cache.service';
import { AiConversationService } from './ai-conversation.service';
import { AiService } from './ai.service';
import { AiController } from './ai.controller';
import { AiConversation } from './entities/ai-conversation.entity';
import { AiMessage } from './entities/ai-message.entity';
import { DiscoveryQueryService } from './queries/discovery-query.service';
import { InventoryQueryService } from './queries/inventory-query.service';
import { SmartStockToolsService } from './tools/smartstock-tools.service';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';

/**
 * Provides the shared AI client, conversation storage and read-only
 * SmartStock agent tools.
 *
 * Imported once in `AppModule`; marked global so feature modules can inject
 * `AiClientService` without importing this module themselves.
 */
@Global()
@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([AiConversation, AiMessage]),
  ],
  providers: [
    {
      provide: AI_CONFIG,
      inject: [ConfigService],
      useFactory: loadAiConfig,
    },
    AiClientService,
    AiChatLoggerService,
    AiConversationCacheService,
    AiConversationService,
    DiscoveryQueryService,
    InventoryQueryService,
    SmartStockToolsService,
    AiService,
    JwtAuthGuard,
  ],
  controllers: [AiController],
  exports: [
    AiClientService,
    AiService,
    AiConversationService,
    SmartStockToolsService,
  ],
})
export class AiModule {}
