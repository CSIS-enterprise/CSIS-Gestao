import { unlink } from 'node:fs/promises';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Arquivo, Documento, Pasta } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { EscopoService } from '../acesso/escopo.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import {
  EVT_CONTEUDO_ALTERADO,
  EVT_CONTEUDO_REMOVIDO,
  EVT_PASTA_ALTERADA,
} from '../integridade/integridade.events';
import {
  EscopoConteudo,
  PAPEIS_GESTAO,
  escopoDoConteudo,
  pastasNaLixeira,
} from './lixeira.util';

export type TipoLixeira = 'arquivo' | 'pasta' | 'documento';
export const TIPOS_LIXEIRA: readonly TipoLixeira[] = [
  'arquivo',
  'pasta',
  'documento',
];

type Item =
  | { tipo: 'arquivo'; item: Arquivo }
  | { tipo: 'pasta'; item: Pasta }
  | { tipo: 'documento'; item: Documento };

const NA_LIXEIRA = { excluido_em: { not: null } } as const;

/// Escopo "de onde o item saiu", no formato do evento de integridade.
function escopoRemovido(item: {
  pasta_id?: string | null;
  pasta_pai_id?: string | null;
  missao_id: string | null;
  projeto_id: string | null;
  area_id: string | null;
  workspace_id: string | null;
}) {
  const pasta = item.pasta_id ?? item.pasta_pai_id ?? null;
  return {
    pasta_id: pasta,
    missao_id: pasta ? null : item.missao_id,
    projeto_id: pasta ? null : item.projeto_id,
    area_id: pasta ? null : item.area_id,
    workspace_id: pasta ? null : item.workspace_id,
  };
}

/// Lixeira do explorador, como a do Drive: o que foi excluído fica aqui,
/// restaurável, até o Admin excluir para sempre (ou esvaziar a Lixeira).
/// Enquanto está na Lixeira, o conteúdo continua no disco e na árvore de
/// integridade — só a exclusão definitiva apaga e recalcula.
@Injectable()
export class LixeiraService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
    private readonly escopoService: EscopoService,
    private readonly eventos: EventEmitter2,
  ) {}

  async listar(escopo: EscopoConteudo, user: AuthenticatedUser) {
    const [pastas, arquivos, documentos] = await Promise.all([
      this.prisma.pasta.findMany({
        where: { ...escopo, ...NA_LIXEIRA },
        orderBy: { excluido_em: 'desc' },
      }),
      this.prisma.arquivo.findMany({
        where: { ...escopo, ...NA_LIXEIRA },
        orderBy: { excluido_em: 'desc' },
      }),
      this.prisma.documento.findMany({
        where: { ...escopo, ...NA_LIXEIRA },
        orderBy: { excluido_em: 'desc' },
      }),
    ]);
    const ocultas = await this.escopoService.pastasOcultas(user, escopo);
    const visivel = (pastaId: string | null) =>
      !pastaId || !ocultas.has(pastaId);
    const nomes = await this.nomes(
      [...pastas, ...arquivos, ...documentos].map((i) => i.excluido_por_id),
    );
    const comNome = <T extends { excluido_por_id: string | null }>(i: T) => ({
      ...i,
      excluido_por_nome:
        (i.excluido_por_id && nomes.get(i.excluido_por_id)) ?? null,
    });
    return {
      pastas: pastas.filter((p) => !ocultas.has(p.id)).map(comNome),
      arquivos: arquivos
        .filter((a) => visivel(a.pasta_id))
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        .map(({ caminho, ...a }) => comNome(a)),
      documentos: documentos.filter((d) => visivel(d.pasta_id)).map(comNome),
    };
  }

  private async nomes(ids: (string | null)[]) {
    const unicos = [...new Set(ids.filter((i): i is string => !!i))];
    const usuarios = await this.prisma.user.findMany({
      where: { id: { in: unicos } },
      select: { id: true, nome: true },
    });
    return new Map(usuarios.map((u) => [u.id, u.nome]));
  }

  private async buscar(tipo: TipoLixeira, id: string): Promise<Item> {
    const item =
      tipo === 'arquivo'
        ? await this.prisma.arquivo.findUnique({ where: { id } })
        : tipo === 'pasta'
          ? await this.prisma.pasta.findUnique({ where: { id } })
          : await this.prisma.documento.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Item não encontrado.');
    return { tipo, item } as Item;
  }

  private async buscarNaLixeira(tipo: TipoLixeira, id: string) {
    const alvo = await this.buscar(tipo, id);
    if (!alvo.item.excluido_em) {
      throw new BadRequestException('Este item não está na Lixeira.');
    }
    return alvo;
  }

  /// Restaurar é de quem podia excluir: o autor ou a coordenação.
  async restaurar(tipo: TipoLixeira, id: string, user: AuthenticatedUser) {
    const alvo = await this.buscarNaLixeira(tipo, id);
    const dono =
      alvo.tipo === 'arquivo'
        ? alvo.item.enviado_por
        : alvo.tipo === 'pasta'
          ? alvo.item.criado_por_id
          : alvo.item.autor_id;
    if (dono !== user.id && !PAPEIS_GESTAO.has(user.papel_global)) {
      throw new ForbiddenException(
        'Só quem criou (ou Admin/Coordenador) pode restaurar este item.',
      );
    }
    const escopo = escopoDoConteudo(alvo.item);
    const naLixeira = await pastasNaLixeira(this.prisma, escopo);
    const restaurado = { excluido_em: null, excluido_por_id: null };

    // Se a pasta onde ele estava ainda está na Lixeira, ele volta para a raiz
    // (restaurar não ressuscita a pasta junto).
    if (alvo.tipo === 'pasta') {
      const pai = alvo.item.pasta_pai_id;
      const paraRaiz = !!pai && naLixeira.has(pai);
      await this.prisma.pasta.update({
        where: { id },
        data: { ...restaurado, ...(paraRaiz ? { pasta_pai_id: null } : {}) },
      });
      if (paraRaiz) {
        this.eventos.emit(EVT_PASTA_ALTERADA, { id, userId: user.id });
        this.eventos.emit(EVT_CONTEUDO_REMOVIDO, {
          escopo: escopoRemovido(alvo.item),
          userId: user.id,
        });
      }
    } else {
      const pasta = alvo.item.pasta_id;
      const paraRaiz = !!pasta && naLixeira.has(pasta);
      const data = { ...restaurado, ...(paraRaiz ? { pasta_id: null } : {}) };
      if (alvo.tipo === 'arquivo') {
        await this.prisma.arquivo.update({ where: { id }, data });
      } else {
        await this.prisma.documento.update({ where: { id }, data });
      }
      if (paraRaiz) {
        this.eventos.emit(EVT_CONTEUDO_ALTERADO, { tipo, id, userId: user.id });
        this.eventos.emit(EVT_CONTEUDO_REMOVIDO, {
          escopo: escopoRemovido(alvo.item),
          userId: user.id,
        });
      }
    }
    await this.auditoriaService.registrar(
      user.id,
      'RESTAURAR',
      entidade(tipo),
      id,
      null,
      null,
    );
    return { ok: true };
  }

  async excluirDefinitivo(
    tipo: TipoLixeira,
    id: string,
    user: AuthenticatedUser,
  ) {
    const alvo = await this.buscarNaLixeira(tipo, id);
    if (alvo.tipo === 'arquivo') await this.apagarArquivo(alvo.item, user);
    else if (alvo.tipo === 'documento')
      await this.apagarDocumento(alvo.item, user);
    else await this.apagarPasta(alvo.item, user);
    this.eventos.emit(EVT_CONTEUDO_REMOVIDO, {
      escopo: escopoRemovido(alvo.item),
      userId: user.id,
    });
    return { ok: true };
  }

  async esvaziar(escopo: EscopoConteudo, user: AuthenticatedUser) {
    // Pastas primeiro: levam junto o que tinham dentro (inclusive itens que
    // também estavam na Lixeira sozinhos).
    const pastas = await this.prisma.pasta.findMany({
      where: { ...escopo, ...NA_LIXEIRA },
      select: { id: true },
    });
    for (const { id } of pastas) {
      // Pode já ter ido junto com uma pasta-mãe também excluída.
      if (
        await this.prisma.pasta.findUnique({
          where: { id },
          select: { id: true },
        })
      ) {
        await this.excluirDefinitivo('pasta', id, user);
      }
    }
    for (const { id } of await this.prisma.arquivo.findMany({
      where: { ...escopo, ...NA_LIXEIRA },
      select: { id: true },
    })) {
      await this.excluirDefinitivo('arquivo', id, user);
    }
    for (const { id } of await this.prisma.documento.findMany({
      where: { ...escopo, ...NA_LIXEIRA },
      select: { id: true },
    })) {
      await this.excluirDefinitivo('documento', id, user);
    }
    return { ok: true };
  }

  /// Apaga do disco (atual e versões anteriores) e do banco. A auditoria
  /// guarda o hash de tudo o que existiu — a prova de que o conteúdo foi
  /// destruído, por quem e quando.
  private async apagarArquivo(arquivo: Arquivo, user: AuthenticatedUser) {
    const versoes = await this.prisma.versaoArquivo.findMany({
      where: { arquivo_id: arquivo.id },
    });
    await this.prisma.arquivo.delete({ where: { id: arquivo.id } });
    for (const caminho of [arquivo.caminho, ...versoes.map((v) => v.caminho)]) {
      await unlink(caminho).catch(() => undefined);
    }
    await this.auditoriaService.registrar(
      user.id,
      'EXCLUIR_DEFINITIVO',
      'Arquivo',
      arquivo.id,
      {
        nome: arquivo.nome,
        hash_sha256: arquivo.hash_sha256,
        enviado_por: arquivo.enviado_por,
        versoes_anteriores: versoes.map((v) => ({
          numero: v.numero,
          hash_sha256: v.hash_sha256,
        })),
      },
      null,
    );
  }

  private async apagarDocumento(doc: Documento, user: AuthenticatedUser) {
    await this.prisma.documento.delete({ where: { id: doc.id } });
    await this.auditoriaService.registrar(
      user.id,
      'EXCLUIR_DEFINITIVO',
      'Documento',
      doc.id,
      { conteudo: doc.conteudo, autor_id: doc.autor_id },
      null,
    );
  }

  /// A pasta e tudo abaixo dela: sub-pastas, arquivos e documentos.
  private async apagarPasta(pasta: Pasta, user: AuthenticatedUser) {
    const todas = await this.prisma.pasta.findMany({
      where: escopoDoConteudo(pasta),
      select: { id: true, pasta_pai_id: true },
    });
    const subarvore = new Set([pasta.id]);
    for (let mudou = true; mudou;) {
      mudou = false;
      for (const p of todas) {
        if (
          p.pasta_pai_id &&
          subarvore.has(p.pasta_pai_id) &&
          !subarvore.has(p.id)
        ) {
          subarvore.add(p.id);
          mudou = true;
        }
      }
    }
    const ids = [...subarvore];
    for (const arquivo of await this.prisma.arquivo.findMany({
      where: { pasta_id: { in: ids } },
    })) {
      await this.apagarArquivo(arquivo, user);
    }
    for (const doc of await this.prisma.documento.findMany({
      where: { pasta_id: { in: ids } },
    })) {
      await this.apagarDocumento(doc, user);
    }
    // Sub-pastas vão junto (onDelete: Cascade em pasta_pai).
    await this.prisma.pasta.delete({ where: { id: pasta.id } });
    await this.auditoriaService.registrar(
      user.id,
      'EXCLUIR_DEFINITIVO',
      'Pasta',
      pasta.id,
      { nome: pasta.nome, subpastas: ids.length - 1 },
      null,
    );
  }
}

function entidade(tipo: TipoLixeira) {
  return tipo === 'arquivo'
    ? 'Arquivo'
    : tipo === 'pasta'
      ? 'Pasta'
      : 'Documento';
}
