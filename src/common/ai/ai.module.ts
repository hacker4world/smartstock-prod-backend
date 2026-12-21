import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AI_CONFIG, loadAiConfig } from './ai.config';
import { AiClientService } from './ai-client.service';
import { AiService } from './ai.service';
import { AiController } from './ai.controller';
import { DiscoveryQueryService } from './queries/discovery-query.service';
import { InventoryQueryService } from './queries/inventory-query.service';
import { SmartStockToolsService } from './tools/smartstock-tools.service';

/**
 * Provides the shared AI client and read-only SmartStock agent tools.
 *
 * Imported once in `AppModule`; marked global so feature modules can inject
 * `AiClientService` without importing this module themselves.
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: AI_CONFIG,
      inject: [ConfigService],
      useFactory: loadAiConfig,
    },
    AiClientService,
    DiscoveryQueryService,
    InventoryQueryService,
    SmartStockToolsService,
    AiService,
  ],
  controllers: [AiController],
  exports: [AiClientService, AiService, SmartStockToolsService],
})
export class AiModule {}
