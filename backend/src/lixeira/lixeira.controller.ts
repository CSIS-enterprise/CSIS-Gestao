import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { Escopo, EscopoParam } from '../acesso/escopo.guard';
import { EscopoGuard } from '../acesso/escopo.guard';
import {
  LixeiraService,
  TIPOS_LIXEIRA,
  type TipoLixeira,
} from './lixeira.service';

const ITEM = EscopoParam(':tipo', 'id', TIPOS_LIXEIRA);

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, EscopoGuard)
export class LixeiraController {
  constructor(private readonly lixeira: LixeiraService) {}

  @Get('projetos/:projetoId/lixeira')
  @Escopo({ tipo: 'projeto', campo: 'projetoId' })
  listarProjeto(
    @Param('projetoId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.listar({ projeto_id: id }, user);
  }

  @Get('areas/:areaId/lixeira')
  @Escopo({ tipo: 'area', campo: 'areaId' })
  listarArea(
    @Param('areaId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.listar({ area_id: id }, user);
  }

  @Get('workspaces/:workspaceId/lixeira')
  @Escopo({ tipo: 'workspace', campo: 'workspaceId' })
  listarWorkspace(
    @Param('workspaceId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.listar({ workspace_id: id }, user);
  }

  @Delete('projetos/:projetoId/lixeira')
  @Roles('ADMIN')
  @Escopo({ tipo: 'projeto', campo: 'projetoId' })
  esvaziarProjeto(
    @Param('projetoId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.esvaziar({ projeto_id: id }, user);
  }

  @Delete('areas/:areaId/lixeira')
  @Roles('ADMIN')
  @Escopo({ tipo: 'area', campo: 'areaId' })
  esvaziarArea(
    @Param('areaId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.esvaziar({ area_id: id }, user);
  }

  @Delete('workspaces/:workspaceId/lixeira')
  @Roles('ADMIN')
  @Escopo({ tipo: 'workspace', campo: 'workspaceId' })
  esvaziarWorkspace(
    @Param('workspaceId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.esvaziar({ workspace_id: id }, user);
  }

  @Post('lixeira/:tipo/:id/restaurar')
  @ITEM
  restaurar(
    @Param('tipo') tipo: TipoLixeira,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.restaurar(tipo, id, user);
  }

  @Delete('lixeira/:tipo/:id')
  @Roles('ADMIN')
  @ITEM
  excluirDefinitivo(
    @Param('tipo') tipo: TipoLixeira,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.lixeira.excluirDefinitivo(tipo, id, user);
  }
}
