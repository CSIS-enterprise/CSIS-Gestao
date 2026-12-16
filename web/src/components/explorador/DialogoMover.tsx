import { useMemo, useState } from "react";
import { ChevronRight, Folder, Home } from "lucide-react";
import type { Pasta } from "@/lib/types";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/// "Organizar → Mover": navega pelas pastas do mesmo projeto/área e move
/// para a que estiver aberta. Ao mover uma pasta, ela e as subpastas dela
/// não aparecem como destino (não dá para pôr uma pasta dentro de si mesma).
export function DialogoMover({
  aberto,
  nome,
  origem,
  pastas,
  pastaMovidaId,
  onMover,
  onFechar,
}: {
  aberto: boolean;
  nome: string;
  /// Pasta onde o item está hoje (null = raiz).
  origem: string | null;
  pastas: Pasta[];
  pastaMovidaId?: string;
  onMover: (destino: string | null) => void;
  onFechar: () => void;
}) {
  const [atual, setAtual] = useState<string | null>(origem);
  const porId = useMemo(() => new Map(pastas.map((p) => [p.id, p])), [pastas]);

  const proibidas = useMemo(() => {
    const ids = new Set<string>();
    if (!pastaMovidaId) return ids;
    ids.add(pastaMovidaId);
    for (let mudou = true; mudou; ) {
      mudou = false;
      for (const p of pastas) {
        if (p.pasta_pai_id && ids.has(p.pasta_pai_id) && !ids.has(p.id)) {
          ids.add(p.id);
          mudou = true;
        }
      }
    }
    return ids;
  }, [pastas, pastaMovidaId]);

  const trilha: Pasta[] = [];
  for (let p = atual ? porId.get(atual) : undefined; p; p = p.pasta_pai_id ? porId.get(p.pasta_pai_id) : undefined) {
    trilha.unshift(p);
    if (trilha.length > 64) break;
  }
  const filhas = pastas
    .filter((p) => p.pasta_pai_id === atual && !proibidas.has(p.id))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));

  return (
    <Dialog open={aberto} onClose={onFechar} className="max-w-lg p-0">
      <div className="border-b border-border px-5 pb-3 pt-5">
        <h2 className="pr-6 text-base font-semibold">Mover “{nome}”</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Local atual: {origem ? (porId.get(origem)?.nome ?? "—") : "Raiz"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1 px-4 py-2 text-sm">
        <button onClick={() => setAtual(null)} className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-accent">
          <Home className="h-3.5 w-3.5" /> Raiz
        </button>
        {trilha.map((p) => (
          <span key={p.id} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            <button onClick={() => setAtual(p.id)} className="rounded px-1.5 py-1 hover:bg-accent">
              {p.nome}
            </button>
          </span>
        ))}
      </div>
      <div className="h-64 overflow-y-auto border-y border-border">
        {filhas.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma pasta aqui.</p>
        ) : (
          filhas.map((p) => (
            <button
              key={p.id}
              onClick={() => setAtual(p.id)}
              className="flex w-full items-center gap-3 px-5 py-2 text-left text-sm hover:bg-accent"
            >
              <Folder className="h-4 w-4 shrink-0" style={{ color: p.cor ?? undefined }} fill={p.cor ?? "none"} />
              <span className="flex-1 truncate">{p.nome}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          ))
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-5 py-3">
        <span className={cn("truncate text-xs text-muted-foreground")}>
          Destino: {trilha.length ? trilha.map((p) => p.nome).join(" / ") : "Raiz"}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onFechar}>
            Cancelar
          </Button>
          <Button size="sm" disabled={atual === origem} onClick={() => onMover(atual)}>
            Mover
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
