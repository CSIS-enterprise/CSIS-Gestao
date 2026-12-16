import type {
  Area,
  Arquivo,
  VersaoArquivo,
  ChecklistItem,
  Coluna,
  Comentario,
  Compartilhamento,
  Documento,
  Entrega,
  Lista,
  LogAuditoria,
  MinhaMissao,
  Missao,
  MissaoLabel,
  Pasta,
  Projeto,
  Revisao,
  TipoRecursoRestringivel,
  User,
  Workspace,
  ResultadoConvite,
  FormularioInscricao,
  ConfiguracaoInscricao,
  CampoInscricao,
  DadosCampoInscricao,
  Inscricao,
} from "./types";

// A API roda atrás de cookie HttpOnly (ver backend/src/auth/auth.controller.ts) —
// nunca guardamos token manualmente, só mandamos `credentials: "include"`.
const BASE = "/api";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    // A validação do servidor pode devolver uma lista de mensagens.
    const mensagem = Array.isArray(body.message) ? body.message.join(" ") : body.message;
    throw new ApiError(res.status, mensagem ?? res.statusText);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
const patch = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined });
const put = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined });
const del = <T>(path: string) => request<T>(path, { method: "DELETE" });

export const api = {
  auth: {
    login: (email: string, senha: string) => post<User>("/auth/login", { email, senha }),
    logout: () => post<{ ok: boolean }>("/auth/logout"),
    me: () => get<User>("/auth/me"),
    // Login com Google: se o servidor tem as credenciais configuradas, e o
    // nome/e-mail do Google aguardando o formulário de cadastro.
    provedores: () => get<{ google: boolean }>("/auth/provedores"),
    googleCadastroPendente: () => get<{ nome: string; email: string }>("/auth/google/cadastro-pendente"),
    listarUsuarios: () => get<User[]>("/auth/usuarios"),
    atualizarPapel: (id: string, papelGlobal: User["papel_global"]) =>
      patch<User>(`/auth/usuarios/${id}/papel`, { papelGlobal }),
    // Convite: a pessoa cria a própria senha pelo link. Sem SMTP configurado
    // o servidor devolve o link para ser copiado e enviado por outro canal.
    convidar: (nome: string, email: string, papelGlobal: User["papel_global"]) =>
      post<ResultadoConvite>("/auth/convites", { nome, email, papelGlobal }),
    reenviarConvite: (id: string) => post<ResultadoConvite>(`/auth/convites/${id}/reenviar`),
    previaConvite: (token: string) =>
      get<{ nome: string; email: string; papel_global: User["papel_global"] }>(`/auth/convites/${encodeURIComponent(token)}`),
    aceitarConvite: (token: string, senha: string) => post<User>("/auth/convites/aceitar", { token, senha }),
    confirmarEmail: (token: string) => post<{ ok: boolean }>("/auth/confirmar-email", { token }),
    definirAtivo: (id: string, ativo: boolean) => patch<User>(`/auth/usuarios/${id}/ativo`, { ativo }),
    esqueciSenha: (email: string) => post<{ ok: boolean }>("/auth/esqueci-senha", { email }),
    redefinirSenha: (token: string, novaSenha: string) =>
      post<{ ok: boolean }>("/auth/redefinir-senha", { token, novaSenha }),
  },

  workspaces: {
    listar: () => get<Workspace[]>("/workspaces"),
    buscar: (id: string) => get<Workspace>(`/workspaces/${id}`),
    criar: (nome: string, descricao?: string) => post<Workspace>("/workspaces", { nome, descricao }),
    atualizar: (id: string, dto: { nome?: string; descricao?: string; logo_data_url?: string | null }) =>
      patch<Workspace>(`/workspaces/${id}`, dto),
  },

  // Sem autenticação — usado pela tela de Login e por qualquer lugar que
  // precise mostrar nome/logo antes de existir sessão.
  branding: {
    obter: () => get<{ nome: string | null; logo_data_url: string | null; envia_emails: boolean }>("/branding"),
  },

  areas: {
    listarPorWorkspace: (workspaceId: string) => get<Area[]>(`/workspaces/${workspaceId}/areas`),
    criar: (workspaceId: string, nome: string, tipo: string) =>
      post<Area>(`/workspaces/${workspaceId}/areas`, { nome, tipo }),
    listarTodas: async (): Promise<Area[]> => {
      const workspaces = await get<Workspace[]>("/workspaces");
      const areasPorWorkspace = await Promise.all(
        workspaces.map((ws) => get<Area[]>(`/workspaces/${ws.id}/areas`)),
      );
      return areasPorWorkspace.flat();
    },
    remover: (id: string) => del<void>(`/areas/${id}`),
    atualizar: (id: string, dto: { nome?: string; publico?: boolean }) => patch<Area>(`/areas/${id}`, dto),
  },

  projetos: {
    listarPorArea: (areaId: string) => get<Projeto[]>(`/areas/${areaId}/projetos`),
    buscar: (id: string) => get<Projeto>(`/projetos/${id}`),
    criar: (areaId: string, nome: string, descricao?: string) =>
      post<Projeto>(`/areas/${areaId}/projetos`, { nome, descricao }),
    atualizar: (id: string, dto: { capa_url?: string | null; video_url?: string | null; publico?: boolean }) =>
      patch<Projeto>(`/projetos/${id}`, dto),
    remover: (id: string) => del<void>(`/projetos/${id}`),
    // Reenvia um pacote baixado via exportar (e editado localmente — ver
    // COMO_SINCRONIZAR.md dentro do próprio zip) — cria só o que é novo no
    // projeto, nunca mexe no que já existe.
    sincronizar: (projetoId: string, arquivoZip: File) => {
      const form = new FormData();
      form.append("pacote", arquivoZip);
      return request<{ missoes_criadas: number; documentos_criados: number; arquivos_criados: number; avisos: string[] }>(
        `/projetos/${projetoId}/sincronizar`,
        { method: "POST", body: form },
      );
    },
    // Sem endpoint agregado no backend (projetos vivem só sob uma Área) —
    // agrega no cliente: workspace(s) -> áreas -> projetos de cada área.
    listarTodos: async (): Promise<Projeto[]> => {
      const workspaces = await get<Workspace[]>("/workspaces");
      const areasPorWorkspace = await Promise.all(
        workspaces.map((ws) => get<Area[]>(`/workspaces/${ws.id}/areas`)),
      );
      const areas = areasPorWorkspace.flat();
      const projetosPorArea = await Promise.all(
        areas.map((area) => get<Projeto[]>(`/areas/${area.id}/projetos`)),
      );
      return projetosPorArea.flat();
    },
  },

  missoes: {
    listarPorProjeto: (projetoId: string) => get<Missao[]>(`/projetos/${projetoId}/missoes`),
    minhas: () => get<MinhaMissao[]>("/missoes/minhas"),
    buscar: (id: string) => get<Missao>(`/missoes/${id}`),
    criar: (projetoId: string, dto: { titulo: string; descricao?: string; valor_bounty?: number; colunaId?: string }) =>
      post<Missao>(`/projetos/${projetoId}/missoes`, dto),
    atualizar: (id: string, dto: { titulo?: string; descricao?: string; prazo?: string | null }) =>
      patch<Missao>(`/missoes/${id}`, dto),
    mover: (id: string, colunaId: string | null, ordem: number) =>
      patch<Missao>(`/missoes/${id}/mover`, { colunaId, ordem }),
    atualizarCapa: (id: string, corCapa: string | null) => patch<Missao>(`/missoes/${id}/capa`, { corCapa }),
    atualizarLabels: (id: string, labelIds: string[]) => patch<Missao>(`/missoes/${id}/labels`, { labelIds }),
    atualizarTags: (id: string, tags: string[]) => patch<Missao>(`/missoes/${id}/tags`, { tags }),
    atribuir: (id: string, responsavelIds: string[]) => patch<Missao>(`/missoes/${id}/atribuir`, { responsavelIds }),
    iniciar: (id: string) => patch<Missao>(`/missoes/${id}/iniciar`, {}),
    // Quadro livre: voltar de etapa, retirar da revisão, reabrir aprovada.
    mudarStatus: (id: string, status: "PENDENTE" | "EM_ANDAMENTO" | "EM_REVISAO" | "APROVADA") =>
      patch<Missao>(`/missoes/${id}/status`, { status }),
    remover: (id: string) => del<void>(`/missoes/${id}`),
  },

  colunas: {
    listarPorProjeto: (projetoId: string) => get<Coluna[]>(`/projetos/${projetoId}/colunas`),
    criar: (projetoId: string, nome: string, limiteWip?: number) =>
      post<Coluna>(`/projetos/${projetoId}/colunas`, { nome, limiteWip }),
    atualizar: (id: string, dto: { nome?: string; limiteWip?: number | null }) =>
      patch<Coluna>(`/colunas/${id}`, dto),
    remover: (id: string) => del<void>(`/colunas/${id}`),
    // Ordem das listas no quadro (arrastar lista, como no Trello).
    reordenar: (projetoId: string, ids: string[]) =>
      patch<void>(`/projetos/${projetoId}/colunas/reordenar`, { ordens: ids.map((id, ordem) => ({ id, ordem })) }),
  },

  missaoLabels: {
    listarPorProjeto: (projetoId: string) => get<MissaoLabel[]>(`/projetos/${projetoId}/labels`),
    criar: (projetoId: string, nome: string, cor: string) =>
      post<MissaoLabel>(`/projetos/${projetoId}/labels`, { nome, cor }),
    atualizar: (id: string, dto: { nome?: string; cor?: string }) => patch<MissaoLabel>(`/labels/${id}`, dto),
    remover: (id: string) => del<void>(`/labels/${id}`),
  },

  entregas: {
    listarPorMissao: (missaoId: string) => get<Entrega[]>(`/missoes/${missaoId}/entregas`),
    criar: (missaoId: string, conteudo?: string) => post<Entrega>(`/missoes/${missaoId}/entregas`, { conteudo }),
    buscar: (id: string) => get<Entrega>(`/entregas/${id}`),
  },

  revisoes: {
    listarPorEntrega: (entregaId: string) => get<Revisao[]>(`/entregas/${entregaId}/revisoes`),
    criar: (entregaId: string, status: "APROVADO" | "REJEITADO", comentario?: string) =>
      post<Revisao>(`/entregas/${entregaId}/revisoes`, { status, comentario }),
    // Exceção: quem executou a missão aprova a própria entrega, com justificativa.
    autoaprovar: (entregaId: string, justificativa?: string) =>
      post<Revisao>(`/entregas/${entregaId}/revisoes`, { status: "APROVADO", autoaprovacao: true, justificativa }),
  },

  comentarios: {
    listarPorMissao: (missaoId: string) => get<Comentario[]>(`/missoes/${missaoId}/comentarios`),
    criar: (missaoId: string, texto: string) => post<Comentario>(`/missoes/${missaoId}/comentarios`, { texto }),
    remover: (id: string) => del<void>(`/comentarios/${id}`),
  },

  checklist: {
    listarPorMissao: (missaoId: string) => get<ChecklistItem[]>(`/missoes/${missaoId}/checklist`),
    criar: (missaoId: string, texto: string) => post<ChecklistItem>(`/missoes/${missaoId}/checklist`, { texto }),
    atualizar: (id: string, dto: { texto?: string; concluido?: boolean }) =>
      patch<ChecklistItem>(`/checklist/${id}`, dto),
    remover: (id: string) => del<void>(`/checklist/${id}`),
  },

  pastas: {
    listarPorProjeto: (projetoId: string, pastaPaiId?: string) =>
      get<Pasta[]>(`/projetos/${projetoId}/pastas${pastaPaiId ? `?pastaPaiId=${pastaPaiId}` : ""}`),
    criar: (projetoId: string, nome: string, pastaPaiId?: string) =>
      post<Pasta>(`/projetos/${projetoId}/pastas`, { nome, pastaPaiId }),
    listarPorWorkspace: (workspaceId: string, pastaPaiId?: string) =>
      get<Pasta[]>(`/workspaces/${workspaceId}/pastas${pastaPaiId ? `?pastaPaiId=${pastaPaiId}` : ""}`),
    criarEmWorkspace: (workspaceId: string, nome: string, pastaPaiId?: string) =>
      post<Pasta>(`/workspaces/${workspaceId}/pastas`, { nome, pastaPaiId }),
    listarPorArea: (areaId: string, pastaPaiId?: string) =>
      get<Pasta[]>(`/areas/${areaId}/pastas${pastaPaiId ? `?pastaPaiId=${pastaPaiId}` : ""}`),
    criarEmArea: (areaId: string, nome: string, pastaPaiId?: string) =>
      post<Pasta>(`/areas/${areaId}/pastas`, { nome, pastaPaiId }),
    renomear: (id: string, nome: string) => patch<Pasta>(`/pastas/${id}`, { nome }),
    /// Mover (pastaPaiId; null = raiz), cor e descrição.
    atualizar: (id: string, dados: { pastaPaiId?: string | null; cor?: string | null; descricao?: string | null }) =>
      patch<Pasta>(`/pastas/${id}`, dados),
    remover: (id: string) => del<void>(`/pastas/${id}`),
  },

  arquivos: {
    listarPorProjeto: (projetoId: string, pastaId?: string) =>
      get<Arquivo[]>(`/projetos/${projetoId}/arquivos${pastaId ? `?pastaId=${pastaId}` : "?pastaId=raiz"}`),
    enviar: (projetoId: string, file: File, pastaId?: string) => {
      const form = new FormData();
      form.append("arquivo", file);
      return request<Arquivo>(`/projetos/${projetoId}/arquivos?pastaId=${pastaId ?? "raiz"}`, {
        method: "POST",
        body: form,
      });
    },
    // Anexo de uma entrega (laudo, evidências): o servidor só aceita do
    // autor e enquanto a entrega aguarda revisão.
    enviarNaEntrega: (projetoId: string, missaoId: string, entregaId: string, file: File) => {
      const form = new FormData();
      form.append("arquivo", file);
      return request<Arquivo>(`/projetos/${projetoId}/arquivos?missaoId=${missaoId}&entregaId=${entregaId}`, {
        method: "POST",
        body: form,
      });
    },
    listarPorWorkspace: (workspaceId: string, pastaId?: string) =>
      get<Arquivo[]>(`/workspaces/${workspaceId}/arquivos${pastaId ? `?pastaId=${pastaId}` : "?pastaId=raiz"}`),
    enviarEmWorkspace: (workspaceId: string, file: File, pastaId?: string) => {
      const form = new FormData();
      form.append("arquivo", file);
      return request<Arquivo>(`/workspaces/${workspaceId}/arquivos?pastaId=${pastaId ?? "raiz"}`, {
        method: "POST",
        body: form,
      });
    },
    listarPorArea: (areaId: string, pastaId?: string) =>
      get<Arquivo[]>(`/areas/${areaId}/arquivos${pastaId ? `?pastaId=${pastaId}` : "?pastaId=raiz"}`),
    enviarEmArea: (areaId: string, file: File, pastaId?: string) => {
      const form = new FormData();
      form.append("arquivo", file);
      return request<Arquivo>(`/areas/${areaId}/arquivos?pastaId=${pastaId ?? "raiz"}`, {
        method: "POST",
        body: form,
      });
    },
    verificarIntegridade: (id: string) =>
      get<{ integro: boolean; ausente: boolean; hash_original: string; hash_atual: string | null }>(
      `/arquivos/${id}/verificar`,
    ),
    renomear: (id: string, nome: string) => patch<Arquivo>(`/arquivos/${id}`, { nome }),
    /// Mover (pastaId; null = raiz) e descrição.
    atualizar: (id: string, dados: { pastaId?: string | null; descricao?: string | null }) =>
      patch<Arquivo>(`/arquivos/${id}`, dados),
    copiar: (id: string) => post<Arquivo>(`/arquivos/${id}/copia`),
    versoes: (id: string) => get<VersaoArquivo[]>(`/arquivos/${id}/versoes`),
    novaVersao: (id: string, file: File) => {
      const form = new FormData();
      form.append("arquivo", file);
      return request<Arquivo>(`/arquivos/${id}/versoes`, { method: "POST", body: form });
    },
    urlDownloadVersao: (id: string, versaoId: string) => `${BASE}/arquivos/${id}/versoes/${versaoId}/download`,
    /// Vai para a Lixeira (restaurável).
    remover: (id: string) => del<void>(`/arquivos/${id}`),
    // Link direto (o cookie de sessão vai junto); o servidor confere o hash
    // antes de entregar e recusa arquivo adulterado.
    urlDownload: (id: string) => `${BASE}/arquivos/${id}/download`,
  },

  listas: {
    listarPorWorkspace: (workspaceId: string) => get<Lista[]>(`/workspaces/${workspaceId}/listas`),
    criar: (workspaceId: string, nome: string) => post<Lista>(`/workspaces/${workspaceId}/listas`, { nome }),
    renomear: (id: string, nome: string) => patch<Lista>(`/listas/${id}`, { nome }),
    remover: (id: string) => del<void>(`/listas/${id}`),
    adicionarMembro: (listaId: string, userId: string) => post<{ ok: boolean }>(`/listas/${listaId}/membros`, { userId }),
    removerMembro: (listaId: string, userId: string) => del<{ ok: boolean }>(`/listas/${listaId}/membros/${userId}`),
  },

  compartilhamento: {
    obter: (tipo: TipoRecursoRestringivel, id: string) => get<Compartilhamento>(`/compartilhamento/${tipo}/${id}`),
    definir: (tipo: TipoRecursoRestringivel, id: string, dto: { restrito: boolean; publico?: boolean; listaIds: string[]; userIds: string[] }) =>
      put<Compartilhamento>(`/compartilhamento/${tipo}/${id}`, dto),
  },

  integridade: {
    consultar: (tipo: "workspace" | "area" | "projeto" | "missao" | "pasta", id: string) =>
      get<{ id: string; ipfs_cid: string | null }>(`/integridade/${tipo}/${id}`),
    recalcularTudo: () =>
      post<{ arquivos: number; documentos: number; pastas: number; missoes: number; projetos: number; areas: number; workspaces: number }>(
        "/integridade/recalcular-tudo",
      ),
  },

  notificacoes: {
    resumo: () =>
      get<{ solicitacoes_cadastro?: number; fila_revisao?: number; missoes_devolvidas: number }>(
        "/notificacoes/resumo",
      ),
  },

  auditoria: {
    listar: (pageSize = 8) => get<{ items: LogAuditoria[]; total: number }>(`/auditoria?pageSize=${pageSize}`),
  },

  documentos: {
    listarPorProjeto: (projetoId: string, pastaId?: string) =>
      get<Documento[]>(`/projetos/${projetoId}/documentos${pastaId ? `?pastaId=${pastaId}` : "?pastaId=raiz"}`),
    buscar: (id: string) => get<Documento>(`/documentos/${id}`),
    criar: (projetoId: string, nome: string, pastaId?: string) =>
      post<Documento>(`/projetos/${projetoId}/documentos`, { conteudo: `# ${nome}\n`, pastaId }),
    listarPorWorkspace: (workspaceId: string, pastaId?: string) =>
      get<Documento[]>(`/workspaces/${workspaceId}/documentos${pastaId ? `?pastaId=${pastaId}` : "?pastaId=raiz"}`),
    criarEmWorkspace: (workspaceId: string, nome: string, pastaId?: string) =>
      post<Documento>(`/workspaces/${workspaceId}/documentos`, { conteudo: `# ${nome}\n`, pastaId }),
    listarPorArea: (areaId: string, pastaId?: string) =>
      get<Documento[]>(`/areas/${areaId}/documentos${pastaId ? `?pastaId=${pastaId}` : "?pastaId=raiz"}`),
    criarEmArea: (areaId: string, nome: string, pastaId?: string) =>
      post<Documento>(`/areas/${areaId}/documentos`, { conteudo: `# ${nome}\n`, pastaId }),
    atualizar: (id: string, conteudo: string) => patch<Documento>(`/documentos/${id}`, { conteudo }),
    mover: (id: string, pastaId: string | null) => patch<Documento>(`/documentos/${id}`, { pastaId: pastaId ?? "raiz" }),
    remover: (id: string) => del<void>(`/documentos/${id}`),
  },

  lixeira: {
    restaurar: (tipo: "arquivo" | "pasta" | "documento", id: string) =>
      post<{ ok: true }>(`/lixeira/${tipo}/${id}/restaurar`),
    /// Só Admin, e só o que já está na Lixeira.
    excluirDefinitivo: (tipo: "arquivo" | "pasta" | "documento", id: string) =>
      del<{ ok: true }>(`/lixeira/${tipo}/${id}`),
    /// `base`: "/projetos/:id", "/areas/:id" ou "/workspaces/:id". Só Admin.
    esvaziar: (base: string) => del<{ ok: true }>(`${base}/lixeira`),
  },

  laudo: {
    compilar: (documentoId: string, templateArquivoId?: string) =>
      post<{ sucesso: boolean; log: string }>(`/documentos/${documentoId}/laudo/compilar`, { templateArquivoId }),
    // O PDF é servido como binário (sendFile), não JSON — a URL em si é o
    // que interessa (usada num <a>/<iframe>), não uma chamada via fetch.
    pdfUrl: (documentoId: string) => `${BASE}/documentos/${documentoId}/laudo/pdf`,
  },

  // Cadastro público: formulário (público) e configuração (equipe).
  inscricao: {
    formulario: () => get<FormularioInscricao>("/inscricao/formulario"),
    inscrever: (dados: FormData) => request<{ ok: boolean; mensagem: string }>("/inscricao", { method: "POST", body: dados }),
    listarCampos: (arquivados = false) => get<CampoInscricao[]>(`/inscricao/campos?arquivados=${arquivados}`),
    criarCampo: (dto: DadosCampoInscricao) => post<CampoInscricao>("/inscricao/campos", dto),
    atualizarCampo: (id: string, dto: Partial<DadosCampoInscricao>) => patch<CampoInscricao>(`/inscricao/campos/${id}`, dto),
    arquivarCampo: (id: string) => del<{ ok: boolean }>(`/inscricao/campos/${id}`),
    configuracao: () => get<ConfiguracaoInscricao>("/inscricao/configuracao"),
    definirConfiguracao: (dto: Partial<ConfiguracaoInscricao>) =>
      put<ConfiguracaoInscricao>("/inscricao/configuracao", dto),
    ordenarCampos: (ids: string[]) => put<CampoInscricao[]>("/inscricao/campos/ordem", { ids }),
  },

  inscricoes: {
    listar: (situacao?: string) => get<Inscricao[]>(`/inscricoes${situacao ? `?situacao=${situacao}` : ""}`),
    // Equipes (Listas de Acesso) e áreas liberadas vão na mesma decisão.
    aprovar: (
      id: string,
      papelGlobal: User["papel_global"],
      opcoes: { observacao?: string; listaIds?: string[]; areaIds?: string[] } = {},
    ) => post<{ ok: boolean }>(`/inscricoes/${id}/aprovar`, { papelGlobal, ...opcoes }),
    recusar: (id: string, observacao?: string) => post<{ ok: boolean }>(`/inscricoes/${id}/recusar`, { observacao }),
    urlAnexo: (id: string, anexoId: string) => `${BASE}/inscricoes/${id}/anexos/${anexoId}`,
  },
};
