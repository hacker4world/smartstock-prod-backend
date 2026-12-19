import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tva } from './entities/tva.entity';
import { TvaController } from './tva.controller';
import { TvaService } from './tva.service';

@Module({
  imports: [TypeOrmModule.forFeature([Tva])],
  controllers: [TvaController],
  providers: [TvaService],
  exports: [TvaService],
})
export class TvaModule {}
