import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebsocketGateway } from './websocket.gateway';
import { WebsocketService } from './websocket.service';
import { SharedJwtModule } from '../jwt/jwt.module';
import { Account } from '../../accounts-module/entities/account.entity';

@Module({
  imports: [SharedJwtModule, TypeOrmModule.forFeature([Account])],
  providers: [WebsocketGateway, WebsocketService],
  exports: [WebsocketService],
})
export class WebsocketModule {}
