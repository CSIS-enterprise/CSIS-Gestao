import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { File, FileText, Folder, RotateCcw, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { ExplorerScope } from "@/lib/explorador";
import { explorador } from "@/lib/explorador";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { extractTitle, formatBytes } from "@/lib/utils";
import { useState } from "react";

type Tipo = "arquivo" | "pasta" | "documento";

interface Linha {
  tipo: Tipo;
  id: string;
  nome: string;
  cor?: string | null;
  excluido_em: string;
  excluido_por_nome: string | null;
  tamanho: number | null;
}

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/// Lixeira do projeto/área/workspace: o que foi excluído continua aqui,
/// restaurável. Excluir para sempre (um item ou tudo) é só do Admin — e fica
/// registrado na auditoria com o hash do que foi apagado.
export function VisaoLixeira({ scope, onAlterado }: { scope: ExplorerScope; onAlterado: () => void }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const admin = user?.papel_global === "ADMIN";
  const api2 = explorador(scope);
  const chave = ["lixeira", scope.type, scope.id];
  const { ask: confirmar, dialog } = useConfirmDialog();
  const [erro, setErro] = useState<string | null>(null);

  const { data, isLoading } = useQuery({ queryKey: chave, queryFn: api2.lixeira });

  const linhas: Linha[] = [
    ...(data?.pastas ?? []).map((p) => ({ tipo: "pasta" as const, id: p.id, nome: p.nome, cor: p.cor, excluido_em: p.excluido_em, excluido_por_nome: p.excluido_por_nome, tamanho: null })),
    ...(data?.documentos ?? []).map((d) => ({ tipo: "documento" as const, id: d.id, nome: extractTitle(d.conteudo), excluido_em: d.excluido_em, excluido_por_nome: d.excluido_por_nome, tamanho: null })),
    ...(data?.arquivos ?? []).map((a) => ({ tipo: "arquivo" as const, id: a.id, nome: a.nome, excluido_em: a.excluido_em, excluido_por_nome: a.excluido_por_nome, tamanho: a.tamanho })),
  ].sort((a, b) => b.excluido_em.localeCompare(a.excluido_em));

  const depois = () => {
    setErro(null);
    qc.invalidateQueries({ queryKey: chave });
    onAlterado();
  };
  const falhou = (e: unknown) => setErro(e instanceof ApiError ? e.message : "Não foi possível concluir.");

  const restaurar = useMutation({
    mutationFn: (l: Linha) => api.lixeira.restaurar(l.tipo, l.id),
    onSuccess: depois,
    onError: falhou,
  });
  const excluir = useMutation({
    mutationFn: async (l: Linha) => {
      const ok = await confirmar({
        titulo: `Excluir “${l.nome}” para sempre?`,
        descricao:
          l.tipo === "pasta"
            ? "A pasta e tudo o que está dentro dela serão apagados do servidor. Não dá para desfazer; a auditoria guarda o registro."
            : "O conteúdo será apagado do servidor. Não dá para desfazer; a auditoria guarda o registro.",
        textoConfirmar: "Excluir para sempre",
        destrutivo: true,
      });
      if (!ok) return;
      return api.lixeira.excluirDefinitivo(l.tipo, l.id);
    },
    onSuccess: depois,
    onError: falhou,
  });
  const esvaziar = useMutation({
    mutationFn: async () => {
      const ok = await confirmar({
        titulo: "Esvaziar a Lixeira?",
        descricao: `Os ${linhas.length} itens serão apagados do servidor para sempre. A auditoria guarda o registro de cada um.`,
        textoConfirmar: "Esvaziar Lixeira",
        destrutivo: true,
      });
      if (!ok) return;
      return api2.esvaziarLixeira();
    },
    onSuccess: depois,
    onError: falhou,
  });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
        <span>
          Os itens na Lixeira podem ser restaurados.{" "}
          {admin ? "Só você, como Admin, pode excluir para sempre." : "Só o Admin exclui para sempre."}
        </span>
        {admin && linhas.length > 0 && (
          <Button size="sm" variant="outline" onClick={() => esvaziar.mutate()}>
            <Trash2 className="h-3.5 w-3.5" /> Esvaziar Lixeira
          </Button>
        )}
      </div>
      {erro && <p className="mb-2 text-xs text-destructive">{erro}</p>}

      {!isLoading && linhas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
          <Trash2 className="h-8 w-8" />
          Nada na Lixeira.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[36rem] table-fixed text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="w-[40%] px-3 py-2 font-medium">Nome</th>
                <th className="px-3 py-2 font-medium">Excluído por</th>
                <th className="px-3 py-2 font-medium">Data da exclusão</th>
                <th className="w-24 px-3 py-2 font-medium">Tamanho</th>
                <th className="w-24" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={`${l.tipo}-${l.id}`} className="group border-b border-border last:border-0 hover:bg-accent">
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      {l.tipo === "pasta" ? (
                        <Folder className="h-4 w-4 shrink-0 text-primary" style={{ color: l.cor ?? undefined }} fill={l.cor ?? "none"} />
                      ) : l.tipo === "documento" ? (
                        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <File className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate" title={l.nome}>
                        {l.nome}
                      </span>
                    </span>
                  </td>
                  <td className="truncate px-3 py-2 text-muted-foreground">{l.excluido_por_nome ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{quando(l.excluido_em)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {l.tamanho !== null ? formatBytes(l.tamanho) : "—"}
                  </td>
                  <td className="px-2">
                    <span className="flex justify-end gap-0.5">
                      <button
                        onClick={() => restaurar.mutate(l)}
                        title="Restaurar"
                        className="rounded p-1.5 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      {admin && (
                        <button
                          onClick={() => excluir.mutate(l)}
                          title="Excluir para sempre"
                          className="rounded p-1.5 text-muted-foreground hover:bg-background hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog}
    </div>
  );
}
