import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { Arquivo } from "@/lib/types";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { formatBytes } from "@/lib/utils";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/// "Gerenciar versões" do Drive: enviar um conteúdo novo para o mesmo
/// arquivo (mesmo nome, lugar e links) e baixar as versões anteriores, cada
/// uma com o hash que tinha.
export function DialogoVersoes({
  arquivo,
  onFechar,
  onAlterado,
}: {
  arquivo: Arquivo | null;
  onFechar: () => void;
  onAlterado: () => void;
}) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atual, setAtual] = useState<Arquivo | null>(arquivo);

  const versoes = useQuery({
    queryKey: ["versoes", arquivo?.id],
    queryFn: () => api.arquivos.versoes(arquivo!.id),
    enabled: !!arquivo,
  });

  const enviar = useMutation({
    mutationFn: (file: File) => api.arquivos.novaVersao(arquivo!.id, file),
    onSuccess: (novo) => {
      setErro(null);
      setAtual(novo);
      qc.invalidateQueries({ queryKey: ["versoes", arquivo?.id] });
      qc.invalidateQueries({ queryKey: ["historico", "arquivo", arquivo?.id] });
      onAlterado();
    },
    onError: (e) => setErro(e instanceof ApiError ? e.message : "Falha ao enviar a nova versão."),
  });

  const mostrado = atual ?? arquivo;
  return (
    <Dialog open={!!arquivo} onClose={onFechar} className="max-w-xl">
      <h2 className="pr-6 text-base font-semibold">Gerenciar versões</h2>
      <p className="mb-4 truncate text-xs text-muted-foreground">{mostrado?.nome}</p>

      {mostrado?.entrega_id ? (
        <p className="mb-4 rounded-md bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          Este arquivo faz parte de uma entrega: trocar o conteúdo mudaria o que foi revisado. Envie um arquivo novo.
        </p>
      ) : (
        <>
          <Button size="sm" onClick={() => input.current?.click()} disabled={enviar.isPending}>
            <Upload className="h-3.5 w-3.5" /> {enviar.isPending ? "Enviando…" : "Enviar nova versão"}
          </Button>
          <input
            ref={input}
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) enviar.mutate(file);
              e.target.value = "";
            }}
          />
        </>
      )}
      {erro && <p className="mt-2 text-xs text-destructive">{erro}</p>}

      <ol className="mt-4 max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {mostrado && (
          <li className="flex items-start gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                Versão {mostrado.versao ?? 1} <span className="font-normal text-primary">· atual</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {quando(mostrado.modificado_em ?? mostrado.enviado_em)} · {formatBytes(mostrado.tamanho)}
              </p>
              <Hash valor={mostrado.hash_sha256} />
            </div>
          </li>
        )}
        {versoes.data?.map((v) => (
          <li key={v.id} className="flex items-start gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                Versão {v.numero} <span className="font-normal text-muted-foreground">· {v.nome}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {quando(v.enviado_em)} · {v.enviado_por_nome ?? "—"} · {formatBytes(v.tamanho)}
              </p>
              <Hash valor={v.hash_sha256} />
            </div>
            <a
              href={api.arquivos.urlDownloadVersao(v.arquivo_id, v.id)}
              download={v.nome}
              title="Baixar esta versão"
              className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Download className="h-4 w-4" />
            </a>
          </li>
        ))}
      </ol>
      {versoes.data?.length === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">Ainda não há versões anteriores.</p>
      )}
    </Dialog>
  );
}

function Hash({ valor }: { valor: string }) {
  return (
    <span className="mt-0.5 flex items-center gap-1">
      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" title={valor}>
        SHA-256 {valor}
      </code>
      <CopyButton value={valor} />
    </span>
  );
}
