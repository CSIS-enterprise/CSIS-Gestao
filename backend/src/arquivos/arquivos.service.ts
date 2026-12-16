import { randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Arquivo, VersaoArquivo } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { EscopoService } from '../acesso/escopo.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import {
  EVT_CONTEUDO_ALTERADO,
  EVT_CONTEUDO_REMOVIDO,
} from '../integridade/integridade.events';
import {
  corrigirNomeUpload,
  nomeSeguroEmDisco,
  sha256Arquivo,
  uploadsDir,
} from './utils/armazenamento';
import {
  PAPEIS_GESTAO,
  escopoDoConteudo,
  pastasNaLixeira,
} from '../lixeira/lixeira.util';

/// Dono de um arquivo: exatamente um entre Projeto, Área e Workspace.
export type EscopoArquivo =
  { projeto_id: string } | { area_id: string } | { workspace_id: string };

export interface ReferenciasUpload {
  pastaId?: string;
  missaoId?: string;
  entregaId?: string;
}

/// `caminho` é o caminho absoluto no disco do servidor — detalhe interno que
/// não tem motivo pra sair na API (e ajudaria quem tenta explorar o servidor).
export type ArquivoPublico = Omit<Arquivo, 'caminho'>;

export function paraPublico(arquivo: Arquivo): ArquivoPublico {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { caminho, ...publico } = arquivo;
  return publico;
}

/// Versão anterior como sai na API — sem o caminho em disco.
export type VersaoPublica = Omit<VersaoArquivo, 'caminho'>;

/// O que dá para mudar num arquivo pelo PATCH (cada campo é opcional).
export interface AlteracoesArquivo {
  nome?: string;
  descricao?: string | null;
  /// `null` = raiz do escopo.
  pastaId?: string | null;
}

@Injectable()
export class ArquivosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoriaService: AuditoriaService,
    private readonly escopoService: EscopoService,
    private readonly eventos: EventEmitter2,
  ) {}

  /// Upload já gravado em disco pelo multer (arquivo temporário). Valida as
  /// referências, calcula o hash por streaming e só então move o arquivo
  /// para o lugar definitivo. Em qualquer falha, o temporário é apagado.
  async enviar(
    escopo: EscopoArquivo,
    file: Express.Multer.File,
    user: AuthenticatedUser,
    refs: ReferenciasUpload = {},
  ): Promise<ArquivoPublico> {
    try {
      await this.validarReferencias(escopo, refs, user);

      const nome = corrigirNomeUpload(file.originalname);
      const hash = await sha256Arquivo(file.path);
      const id = randomUUID();
      const caminho = join(uploadsDir(), `${id}-${nomeSeguroEmDisco(nome)}`);
      await mkdir(uploadsDir(), { recursive: true });
      await rename(file.path, caminho);

      const arquivo = await this.prisma.arquivo
        .create({
          data: {
            id,
            ...escopo,
            pasta_id: refs.pastaId,
            missao_id: refs.missaoId,
            entrega_id: refs.entregaId,
            nome,
            caminho,
            hash_sha256: hash,
            tamanho: file.size,
            tipo_mime: file.mimetype || 'application/octet-stream',
            enviado_por: user.id,
          },
        })
        .catch(async (erro: unknown) => {
          await unlink(caminho).catch(() => undefined);
          throw erro;
        });

      await this.auditoriaService.registrar(
        user.id,
        'UPLOAD',
        'Arquivo',
        arquivo.id,
        null,
        {
          nome: arquivo.nome,
          hash_sha256: arquivo.hash_sha256,
          tamanho: arquivo.tamanho,
        },
      );
      this.eventos.emit(EVT_CONTEUDO_ALTERADO, {
        tipo: 'arquivo',
        id: arquivo.id,
        userId: user.id,
      });
      return paraPublico(arquivo);
    } finally {
      // Se já foi movido, o temporário não existe mais e isto não faz nada.
      await unlink(file.path).catch(() => undefined);
    }
  }

  private async validarReferencias(
    escopo: EscopoArquivo,
    refs: ReferenciasUpload,
    user: AuthenticatedUser,
  ) {
    if (refs.pastaId) {
      await this.escopoService.assertPastaNoEscopo(refs.pastaId, escopo);
    }
    if ((refs.missaoId || refs.entregaId) && !('projeto_id' in escopo)) {
      throw new BadRequestException(
        'Missão/entrega só podem ser informadas em upload de projeto.',
      );
    }
    const projetoId = 'projeto_id' in escopo ? escopo.projeto_id : null;
    if (refs.missaoId) {
      const missao = await this.prisma.missao.findUnique({
        where: { id: refs.missaoId },
        select: { projeto_id: true },
      });
      if (!missao || missao.projeto_id !== projetoId) {
        throw new BadRequestException(
          'A missão informada não existe ou pertence a outro projeto.',
        );
      }
    }
    if (refs.entregaId) {
      const entrega = await this.prisma.entrega.findUnique({
        where: { id: refs.entregaId },
        include: { missao: { select: { projeto_id: true } } },
      });
      if (!entrega || entrega.missao.projeto_id !== projetoId) {
        throw new BadRequestException(
          'A entrega informada não existe ou pertence a outro projeto.',
        );
      }
      // Anexar depois de revisada mudaria o que foi aprovado/rejeitado.
      if (entrega.autor_id !== user.id || entrega.status !== 'EM_REVISAO') {
        throw new ForbiddenException(
          'Só o autor pode anexar arquivos à entrega, e só enquanto ela aguarda revisão.',
        );
      }
    }
  }

  async listar(
    escopo: EscopoArquivo,
    user: AuthenticatedUser,
    filtros: { missaoId?: string; pastaId?: string } = {},
  ): Promise<ArquivoPublico[]> {
    const arquivos = await this.prisma.arquivo.findMany({
      where: {
        ...escopo,
        excluido_em: null,
        missao_id: filtros.missaoId,
        ...(filtros.pastaId !== undefined
          ? { pasta_id: filtros.pastaId === 'raiz' ? null : filtros.pastaId }
          : {}),
      },
      orderBy: { enviado_em: 'desc' },
    });
    const naLixeira = await pastasNaLixeira(this.prisma, escopo);
    const visiveis = await this.escopoService.filtrarPorPasta(
      user,
      escopo,
      arquivos.filter((a) => !a.pasta_id || !naLixeira.has(a.pasta_id)),
    );
    return this.comNomeDeQuemEnviou(visiveis.map(paraPublico));
  }

  /// `enviado_por` é um id solto (sem relação no schema): resolve os nomes em
  /// uma consulta só, para a coluna "Enviado por" do explorador.
  private async comNomeDeQuemEnviou<T extends { enviado_por: string }>(
    arquivos: T[],
  ): Promise<(T & { enviado_por_nome: string | null })[]> {
    const ids = [...new Set(arquivos.map((a) => a.enviado_por))];
    const usuarios = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, nome: true },
    });
    const nomes = new Map(usuarios.map((u) => [u.id, u.nome]));
    return arquivos.map((a) => ({
      ...a,
      enviado_por_nome: nomes.get(a.enviado_por) ?? null,
    }));
  }

  historico(id: string) {
    return this.auditoriaService.historico('Arquivo', id);
  }

  private async buscarRegistro(id: string): Promise<Arquivo> {
    const arquivo = await this.prisma.arquivo.findUnique({ where: { id } });
    if (!arquivo) {
      throw new NotFoundException('Arquivo não encontrado.');
    }
    return arquivo;
  }

  async buscar(id: string) {
    const [arquivo] = await this.comNomeDeQuemEnviou([
      paraPublico(await this.buscarRegistro(id)),
    ]);
    return arquivo;
  }

  async verificarIntegridade(id: string) {
    const arquivo = await this.buscarRegistro(id);
    const hashAtual = await sha256Arquivo(arquivo.caminho).catch(() => null);
    return {
      integro: hashAtual === arquivo.hash_sha256,
      ausente: hashAtual === null,
      hash_original: arquivo.hash_sha256,
      hash_atual: hashAtual,
    };
  }

  /// Para download: confere o hash ANTES de servir — um arquivo adulterado
  /// em disco nunca sai da plataforma como se fosse a evidência original.
  /// `inline`: visualização no navegador (painel de detalhes) — registra
  /// VISUALIZAR em vez de DOWNLOAD na trilha de custódia.
  async prepararDownload(id: string, userId: string, inline = false) {
    const arquivo = await this.buscarRegistro(id);
    const existe = await access(arquivo.caminho)
      .then(() => true)
      .catch(() => false);
    if (!existe) {
      throw new NotFoundException(
        'O conteúdo deste arquivo não está mais no servidor.',
      );
    }
    const hashAtual = await sha256Arquivo(arquivo.caminho);
    if (hashAtual !== arquivo.hash_sha256) {
      await this.auditoriaService.registrar(
        userId,
        'FALHA_INTEGRIDADE',
        'Arquivo',
        id,
        null,
        {
          hash_original: arquivo.hash_sha256,
          hash_atual: hashAtual,
        },
      );
      throw new ConflictException(
        'Falha de integridade: o conteúdo em disco não bate com o hash registrado no envio. Download bloqueado.',
      );
    }
    await this.auditoriaService.registrar(
      userId,
      inline ? 'VISUALIZAR' : 'DOWNLOAD',
      'Arquivo',
      id,
      null,
      { hash_sha256: hashAtual },
    );
    return arquivo;
  }

  // Renomear só troca o nome de exibição (`nome`) — o arquivo em disco
  // continua no mesmo `caminho` (que já carrega um prefixo de id, nunca
  // colide) e o hash de integridade não é afetado. É esse `nome` que o
  // compilador de laudo usa pra resolver uma referência tipo `logo.png` no
  // markdown (arquivos na raiz do projeto, ver
  // LaudoCompilerService.materializarArquivosDoProjeto).
  async atualizar(
    id: string,
    dto: AlteracoesArquivo,
    user: AuthenticatedUser,
  ): Promise<ArquivoPublico> {
    const anterior = await this.buscarRegistro(id);
    const movendo =
      dto.pastaId !== undefined && dto.pastaId !== anterior.pasta_id;
    if (movendo && dto.pastaId) {
      await this.escopoService.assertPastaNoEscopo(
        dto.pastaId,
        escopoDoConteudo(anterior),
      );
      await this.escopoService.assertPodeAcessar(user, 'pasta', dto.pastaId);
    }
    const renomeando = dto.nome !== undefined && dto.nome !== anterior.nome;
    const atualizado = await this.prisma.arquivo.update({
      where: { id },
      data: {
        nome: dto.nome,
        descricao:
          dto.descricao === undefined
            ? undefined
            : dto.descricao?.trim() || null,
        pasta_id: movendo ? dto.pastaId : undefined,
      },
    });
    if (renomeando) {
      await this.auditoriaService.registrar(
        user.id,
        'RENOMEAR',
        'Arquivo',
        id,
        { nome: anterior.nome },
        { nome: atualizado.nome },
      );
    }
    if (
      dto.descricao !== undefined &&
      atualizado.descricao !== anterior.descricao
    ) {
      await this.auditoriaService.registrar(
        user.id,
        'ATUALIZAR',
        'Arquivo',
        id,
        { descricao: anterior.descricao },
        { descricao: atualizado.descricao },
      );
    }
    if (movendo) {
      await this.auditoriaService.registrar(
        user.id,
        'MOVER',
        'Arquivo',
        id,
        { pasta_id: anterior.pasta_id },
        { pasta_id: atualizado.pasta_id },
      );
      // O pai antigo perdeu um filho: recalcula a partir de lá também.
      this.eventos.emit(EVT_CONTEUDO_REMOVIDO, {
        escopo: {
          pasta_id: anterior.pasta_id,
          missao_id: anterior.pasta_id ? null : anterior.missao_id,
          projeto_id: anterior.pasta_id ? null : anterior.projeto_id,
          area_id: anterior.pasta_id ? null : anterior.area_id,
          workspace_id: anterior.pasta_id ? null : anterior.workspace_id,
        },
        userId: user.id,
      });
    }
    // O nome entra na composição do hash do diretório-pai (ver
    // IntegridadeService.recalcularPasta) — mesmo sem o conteúdo mudar, o
    // hash do pai precisa refletir o novo nome e o novo lugar.
    if (renomeando || movendo) {
      this.eventos.emit(EVT_CONTEUDO_ALTERADO, {
        tipo: 'arquivo',
        id,
        userId: user.id,
      });
    }
    return paraPublico(atualizado);
  }

  /// Conteúdo de Área/Workspace só é criado pela coordenação (as rotas de
  /// envio já exigem isso); cópia e nova versão seguem a mesma regra.
  private assertPodeCriarNoEscopo(arquivo: Arquivo, user: AuthenticatedUser) {
    if (!arquivo.projeto_id && !PAPEIS_GESTAO.has(user.papel_global)) {
      throw new ForbiddenException(
        'Só Admin/Coordenador cria arquivos em Área ou Recursos.',
      );
    }
  }

  /// "Fazer uma cópia": outro arquivo, com o mesmo conteúdo (e portanto o
  /// mesmo hash), no mesmo lugar. Não herda missão nem entrega — é avulso.
  async copiar(id: string, user: AuthenticatedUser): Promise<ArquivoPublico> {
    const original = await this.buscarRegistro(id);
    this.assertPodeCriarNoEscopo(original, user);
    // Só copia conteúdo íntegro: uma cópia de algo adulterado herdaria o
    // hash original e passaria por evidência legítima.
    if (
      (await sha256Arquivo(original.caminho).catch(() => null)) !==
      original.hash_sha256
    ) {
      throw new ConflictException(
        'Falha de integridade: o conteúdo em disco não bate com o hash registrado. Cópia bloqueada.',
      );
    }
    const novoId = randomUUID();
    const nome = `Cópia de ${original.nome}`;
    const caminho = join(uploadsDir(), `${novoId}-${nomeSeguroEmDisco(nome)}`);
    await copyFile(original.caminho, caminho);
    const copia = await this.prisma.arquivo
      .create({
        data: {
          id: novoId,
          ...escopoDoConteudo(original),
          pasta_id: original.pasta_id,
          nome,
          caminho,
          hash_sha256: original.hash_sha256,
          tamanho: original.tamanho,
          tipo_mime: original.tipo_mime,
          enviado_por: user.id,
          descricao: original.descricao,
        },
      })
      .catch(async (erro: unknown) => {
        await unlink(caminho).catch(() => undefined);
        throw erro;
      });
    await this.auditoriaService.registrar(
      user.id,
      'COPIAR',
      'Arquivo',
      copia.id,
      { origem_id: original.id },
      { nome: copia.nome, hash_sha256: copia.hash_sha256 },
    );
    this.eventos.emit(EVT_CONTEUDO_ALTERADO, {
      tipo: 'arquivo',
      id: copia.id,
      userId: user.id,
    });
    return paraPublico(copia);
  }

  /// "Gerenciar versões → Enviar nova versão": o arquivo continua o mesmo
  /// (mesmo id, mesmo lugar, links e referências intactos) e o conteúdo
  /// substituído vira uma VersaoArquivo, com o hash que tinha.
  async novaVersao(
    id: string,
    file: Express.Multer.File,
    user: AuthenticatedUser,
  ): Promise<ArquivoPublico> {
    try {
      const anterior = await this.buscarRegistro(id);
      this.assertPodeCriarNoEscopo(anterior, user);
      if (anterior.entrega_id) {
        throw new ConflictException(
          'Este arquivo faz parte de uma entrega — trocar o conteúdo mudaria o que foi revisado. Envie um arquivo novo.',
        );
      }
      const nome = corrigirNomeUpload(file.originalname);
      const hash = await sha256Arquivo(file.path);
      const caminho = join(
        uploadsDir(),
        `${randomUUID()}-${nomeSeguroEmDisco(nome)}`,
      );
      await mkdir(uploadsDir(), { recursive: true });
      await rename(file.path, caminho);

      const atualizado = await this.prisma
        .$transaction([
          this.prisma.versaoArquivo.create({
            data: {
              arquivo_id: id,
              numero: anterior.versao,
              nome: anterior.nome,
              caminho: anterior.caminho,
              hash_sha256: anterior.hash_sha256,
              tamanho: anterior.tamanho,
              tipo_mime: anterior.tipo_mime,
              enviado_por: anterior.modificado_por ?? anterior.enviado_por,
              enviado_em: anterior.modificado_em,
            },
          }),
          this.prisma.arquivo.update({
            where: { id },
            data: {
              caminho,
              hash_sha256: hash,
              tamanho: file.size,
              tipo_mime: file.mimetype || 'application/octet-stream',
              versao: anterior.versao + 1,
              modificado_em: new Date(),
              modificado_por: user.id,
            },
          }),
        ])
        .then(([, arquivo]) => arquivo)
        .catch(async (erro: unknown) => {
          await unlink(caminho).catch(() => undefined);
          throw erro;
        });

      await this.auditoriaService.registrar(
        user.id,
        'NOVA_VERSAO',
        'Arquivo',
        id,
        {
          versao: anterior.versao,
          hash_sha256: anterior.hash_sha256,
          tamanho: anterior.tamanho,
        },
        {
          versao: atualizado.versao,
          hash_sha256: atualizado.hash_sha256,
          tamanho: atualizado.tamanho,
          nome_enviado: nome,
        },
      );
      this.eventos.emit(EVT_CONTEUDO_ALTERADO, {
        tipo: 'arquivo',
        id,
        userId: user.id,
      });
      return paraPublico(atualizado);
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
  }

  async listarVersoes(
    id: string,
  ): Promise<(VersaoPublica & { enviado_por_nome: string | null })[]> {
    await this.buscarRegistro(id);
    const versoes = await this.prisma.versaoArquivo.findMany({
      where: { arquivo_id: id },
      orderBy: { numero: 'desc' },
    });
    return this.comNomeDeQuemEnviou(
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      versoes.map(({ caminho, ...publica }) => publica),
    );
  }

  /// Download de uma versão anterior — mesma conferência de hash do atual.
  async prepararDownloadVersao(id: string, versaoId: string, userId: string) {
    const versao = await this.prisma.versaoArquivo.findUnique({
      where: { id: versaoId },
    });
    if (!versao || versao.arquivo_id !== id) {
      throw new NotFoundException('Versão não encontrada.');
    }
    const hashAtual = await sha256Arquivo(versao.caminho).catch(() => null);
    if (hashAtual !== versao.hash_sha256) {
      await this.auditoriaService.registrar(
        userId,
        'FALHA_INTEGRIDADE',
        'Arquivo',
        id,
        null,
        {
          versao: versao.numero,
          hash_original: versao.hash_sha256,
          hash_atual: hashAtual,
        },
      );
      throw new ConflictException(
        'Falha de integridade: o conteúdo desta versão não bate com o hash registrado. Download bloqueado.',
      );
    }
    await this.auditoriaService.registrar(
      userId,
      'DOWNLOAD',
      'Arquivo',
      id,
      null,
      {
        versao: versao.numero,
        hash_sha256: hashAtual,
      },
    );
    return versao;
  }

  /// Evidência só é excluída por quem enviou ou pela coordenação. Excluir
  /// manda para a Lixeira: some das listagens, mas o conteúdo continua no
  /// servidor e pode ser restaurado (ver LixeiraService).
  async remover(id: string, user: AuthenticatedUser) {
    const anterior = await this.buscarRegistro(id);
    if (
      anterior.enviado_por !== user.id &&
      !PAPEIS_GESTAO.has(user.papel_global)
    ) {
      throw new ForbiddenException(
        'Só quem enviou o arquivo (ou Admin/Coordenador) pode excluí-lo.',
      );
    }
    await this.prisma.arquivo.update({
      where: { id },
      data: { excluido_em: new Date(), excluido_por_id: user.id },
    });
    await this.auditoriaService.registrar(
      user.id,
      'MOVER_LIXEIRA',
      'Arquivo',
      id,
      { nome: anterior.nome, hash_sha256: anterior.hash_sha256 },
      null,
    );
    return { ok: true };
  }
}
