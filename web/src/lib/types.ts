// Tipos espelhando as entidades do backend (prisma/schema.prisma).
// ipfs_cid aparece nos nós de pasta e nos nós de conteúdo — ver
// backend/prisma/schema.prisma e docs/adr/0001-sem-blockchain-postgres-ipfs.md.

export type PapelGlobal = "ADMIN" | "LIDER" | "REVISOR" | "COLABORADOR";

export type SituacaoUsuario = "ATIVO" | "CONVIDADO" | "AGUARDANDO_EMAIL" | "PENDENTE" | "RECUSADO" | "DESATIVADO";

export interface User {
  id: string;
  nome: string;
  email: string;
  papel_global: PapelGlobal;
  criado_em: string;
  situacao: SituacaoUsuario;
  ativo: boolean;
  ultimo_acesso: string | null;
}

export interface ResultadoConvite {
  usuario: User;
  email_enviado: boolean;
  /// Só vem quando o e-mail não foi enviado (SMTP não configurado).
  link?: string;
}

export type TipoCampoInscricao =
  | "TEXTO"
  | "TEXTO_LONGO"
  | "NUMERO"
  | "DATA"
  | "EMAIL"
  | "TELEFONE"
  | "URL"
  | "SELECAO"
  | "MULTIPLA"
  | "ARQUIVO"
  | "ACEITE";

export interface DadosCampoInscricao {
  rotulo: string;
  ajuda?: string;
  tipo: TipoCampoInscricao;
  obrigatorio?: boolean;
  opcoes?: string[];
}

export interface CampoInscricao {
  id: string;
  rotulo: string;
  ajuda: string | null;
  tipo: TipoCampoInscricao;
  obrigatorio: boolean;
  opcoes: string[];
  ordem: number;
  arquivado: boolean;
}

export interface ConfiguracaoInscricao {
  link_externo: string | null;
  instrucao_externa: string | null;
}

export interface FormularioInscricao {
  aberto: boolean;
  /// Etapa complementar fora da plataforma (Google Forms, Typeform...).
  formulario_externo: { link: string; instrucao: string | null } | null;
  campos: Pick<CampoInscricao, "id" | "rotulo" | "ajuda" | "tipo" | "obrigatorio" | "opcoes">[];
}

export interface RespostaInscricao {
  campo_id: string;
  rotulo: string;
  tipo: TipoCampoInscricao;
  valor: string | number | boolean | string[] | null;
}

export interface Inscricao {
  id: string;
  criado_em: string;
  respostas: RespostaInscricao[];
  observacao: string | null;
  decidido_em: string | null;
  decidido_por: { id: string; nome: string } | null;
  user: { id: string; nome: string; email: string; situacao: SituacaoUsuario; papel_global: PapelGlobal };
  anexos: { id: string; campo_id: string; nome: string; tamanho: number; tipo_mime: string; hash_sha256: string }[];
}

export interface Workspace {
  id: string;
  nome: string;
  descricao: string | null;
  logo_data_url: string | null;
  ipfs_cid: string | null;
}

export interface Area {
  id: string;
  workspace_id: string;
  nome: string;
  tipo: string;
  ipfs_cid: string | null;
  restrito: boolean;
  publico: boolean;
  criado_por_id: string | null;
}

export type ProjetoStatus = "ATIVO" | "ARQUIVADO" | "CONCLUIDO";

export interface Projeto {
  id: string;
  area_id: string;
  nome: string;
  descricao: string | null;
  status: ProjetoStatus;
  prazo: string | null;
  ipfs_cid: string | null;
  restrito: boolean;
  criado_por_id: string | null;
  capa_url: string | null;
  video_url: string | null;
  publico: boolean;
}

export type MissaoStatus = "PENDENTE" | "EM_ANDAMENTO" | "EM_REVISAO" | "APROVADA" | "REJEITADA";

export interface Missao {
  id: string;
  projeto_id: string;
  titulo: string;
  descricao: string | null;
  status: MissaoStatus;
  prazo: string | null;
  criterio_aceite: string | null;
  valor_bounty: number | null;
  tags: string[];
  ipfs_cid: string | null;
  coluna_id: string | null;
  ordem: number;
  cor_capa: string | null;
  responsaveis?: { user: User }[];
  labels?: { label: MissaoLabel }[];
  projeto?: { id: string; nome: string };
  entregas?: Entrega[];
  // Vêm nas listagens dos quadros (projeto e Minhas Missões), para o card.
  checklist?: { total: number; concluidos: number };
  contagens?: { comentarios: number; anexos: number };
}

/// Item de "Minhas Missões" (GET /missoes/minhas): a missão com o que a fila
/// pessoal precisa para decidir o próximo passo sem abrir a missão.
export interface MinhaMissao extends Missao {
  projeto: { id: string; nome: string };
  checklist: { total: number; concluidos: number };
  contagens: { comentarios: number; anexos: number };
  ultima_entrega: {
    id: string;
    status: EntregaStatus;
    criado_em: string;
    revisao: {
      status: RevisaoStatus;
      comentario: string | null;
      autoaprovacao: boolean;
      criado_em: string;
      revisor: { id: string; nome: string };
    } | null;
  } | null;
}

export interface Coluna {
  id: string;
  projeto_id: string;
  nome: string;
  ordem: number;
  limite_wip: number | null;
}

export interface MissaoLabel {
  id: string;
  projeto_id: string;
  nome: string;
  cor: string;
}

// Escopo mutuamente exclusivo: exatamente um de projeto_id/area_id/workspace_id
// é preenchido (ver backend/prisma/schema.prisma e pastas.service.ts) — assim
// a mesma entidade Pasta serve Projetos, Áreas ("Marketing" etc) e Recursos
// (nível Workspace, ex: Logos/Templates/Prompts).
export interface Pasta {
  id: string;
  projeto_id: string | null;
  area_id: string | null;
  workspace_id: string | null;
  missao_id: string | null;
  pasta_pai_id: string | null;
  nome: string;
  ipfs_cid: string | null;
  criado_em: string;
  criado_por_id?: string | null;
  criado_por_nome?: string | null;
  descricao?: string | null;
  /// Cor da pasta (paleta do Drive); null = padrão.
  cor?: string | null;
  excluido_em?: string | null;
}

export interface Arquivo {
  id: string;
  projeto_id: string | null;
  area_id: string | null;
  workspace_id: string | null;
  missao_id: string | null;
  pasta_id: string | null;
  nome: string;
  hash_sha256: string;
  ipfs_cid: string | null;
  tamanho: number;
  tipo_mime: string;
  enviado_em: string;
  enviado_por?: string;
  enviado_por_nome?: string | null;
  descricao?: string | null;
  /// Versão atual (1 = a original); as anteriores em GET /arquivos/:id/versoes.
  versao?: number;
  modificado_em?: string;
  entrega_id?: string | null;
  excluido_em?: string | null;
}

/// Versão anterior de um arquivo ("Gerenciar versões").
export interface VersaoArquivo {
  id: string;
  arquivo_id: string;
  numero: number;
  nome: string;
  hash_sha256: string;
  tamanho: number;
  tipo_mime: string;
  enviado_por: string;
  enviado_por_nome: string | null;
  enviado_em: string;
  substituida_em: string;
}

/// O que está na Lixeira de um projeto/área/workspace.
type NaLixeira<T> = T & { excluido_em: string; excluido_por_nome: string | null };
export interface Lixeira {
  pastas: NaLixeira<Pasta>[];
  arquivos: NaLixeira<Arquivo>[];
  documentos: NaLixeira<Documento>[];
}

/// Uma entrada do histórico de um arquivo/documento (cadeia de custódia).
export interface EventoHistorico {
  id: string;
  acao: string;
  timestamp: string;
  user: { id: string; nome: string } | null;
}

export interface LogAuditoria {
  id: string;
  user_id: string | null;
  acao: string;
  entidade: string;
  entidade_id: string;
  timestamp: string;
  dados_novos?: Record<string, unknown> | null;
  user?: { id: string; nome: string; email: string } | null;
}

export interface Documento {
  id: string;
  projeto_id: string | null;
  area_id: string | null;
  workspace_id: string | null;
  missao_id: string | null;
  pasta_id: string | null;
  autor_id: string;
  tipo: string;
  conteudo: string;
  tags: string[];
  ipfs_cid: string | null;
  criado_em: string;
  atualizado_em: string;
  excluido_em?: string | null;
}

// RETIRADA: a pessoa tirou a entrega da revisão pelo quadro livre.
export type EntregaStatus = "EM_REVISAO" | "APROVADA" | "REJEITADA" | "RETIRADA";

export interface Entrega {
  id: string;
  missao_id: string;
  autor_id: string;
  conteudo: string;
  status: EntregaStatus;
  criado_em: string;
  autor?: { id: string; nome: string; email: string };
  revisoes?: Revisao[];
  arquivos?: Arquivo[];
}

export type RevisaoStatus = "APROVADO" | "REJEITADO";

export interface Revisao {
  id: string;
  entrega_id: string;
  revisor_id: string;
  status: RevisaoStatus;
  comentario: string | null;
  criado_em: string;
  /// Quem executou a missão aprovou a própria entrega (exceção do TCC v4).
  autoaprovacao: boolean;
  justificativa: string | null;
  revisor?: { id: string; nome: string; email: string };
}

export interface Comentario {
  id: string;
  missao_id: string;
  autor_id: string;
  texto: string;
  criado_em: string;
  autor?: { id: string; nome: string };
}

export interface ChecklistItem {
  id: string;
  missao_id: string;
  texto: string;
  concluido: boolean;
  ordem: number;
}

// Listas de Acesso — grupos de nome livre usados só pra RESTRINGIR a
// visibilidade de um Projeto/Área/Pasta específico (estilo "compartilhar"
// do Drive). Por padrão nada é restrito; ver SettingsPage e o botão
// "Compartilhar" nas páginas de Projeto/Área.
export interface Lista {
  id: string;
  workspace_id: string;
  nome: string;
  criado_em: string;
  membros?: { user: User }[];
}

export type TipoRecursoRestringivel = "projeto" | "area" | "pasta";

export interface Compartilhamento {
  restrito: boolean;
  publico: boolean;
  listas: { id: string; nome: string }[];
  usuarios: { id: string; nome: string; email: string }[];
}
