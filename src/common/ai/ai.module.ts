import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebsocketModule } from '../websocket/websocket.module';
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
import { ReferenceQueryService } from './queries/reference-query.service';
import { OperationsQueryService } from './queries/operations-query.service';
import { FieldQueryService } from './queries/field-query.service';
import { RecordsQueryService } from './queries/records-query.service';
import { DocumentsQueryService } from './documents/documents-query.service';
import { GeneratedDocumentsService } from './documents/generated-documents.service';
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
    WebsocketModule,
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
    ReferenceQueryService,
    OperationsQueryService,
    FieldQueryService,
    RecordsQueryService,
    DocumentsQueryService,
    GeneratedDocumentsService,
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
