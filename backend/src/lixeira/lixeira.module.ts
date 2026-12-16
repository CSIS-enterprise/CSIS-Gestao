import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module';
import { LixeiraController } from './lixeira.controller';
import { LixeiraService } from './lixeira.service';

@Module({
  imports: [AuditoriaModule],
  controllers: [LixeiraController],
  providers: [LixeiraService],
})
export class LixeiraModule {}
