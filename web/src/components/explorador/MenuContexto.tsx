import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/// Paleta de "Organizar → Cor da pasta" do Google Drive.
export const CORES_PASTA = [
  "#ac725e", "#d06b64", "#f83a22", "#fa573c", "#ff7537", "#ffad46", "#fad165", "#fbe983",
  "#b3dc6c", "#7bd148", "#16a765", "#42d692", "#92e1c0", "#9fe1e7", "#9fc6e7", "#4986e7",
  "#9a9cff", "#b99aff", "#a47ae2", "#cd74e6", "#f691b2", "#cca6ac", "#c2c2c2", "#8f8f8f",
];

export type ItemMenu =
  | { tipo?: "acao"; rotulo: string; icone: LucideIcon; onClick: () => void; destrutivo?: boolean }
  | { tipo: "separador" }
  | { tipo: "submenu"; rotulo: string; icone: LucideIcon; itens: ItemMenu[] }
  | { tipo: "conteudo"; chave: string; conteudo: ReactNode };

/// Menu flutuante do explorador (botão direito ou "⋮"), no modelo do Drive:
/// ações, separadores e submenus que abrem ao lado. Aparece em `x`,`y` da
/// tela e se ajusta para não sair da janela.
export function MenuContexto({
  x,
  y,
  itens,
  onFechar,
}: {
  x: number;
  y: number;
  itens: ItemMenu[];
  onFechar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const fechar = (e: Event) => {
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return;
      onFechar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    document.addEventListener("mousedown", fechar);
    document.addEventListener("contextmenu", fechar, true);
    window.addEventListener("keydown", tecla);
    window.addEventListener("resize", onFechar);
    return () => {
      document.removeEventListener("mousedown", fechar);
      document.removeEventListener("contextmenu", fechar, true);
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("resize", onFechar);
    };
  }, [onFechar]);

  return (
    <div
      ref={ref}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-50"
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Lista itens={itens} onFechar={onFechar} />
    </div>
  );
}

function Lista({ itens, onFechar }: { itens: ItemMenu[]; onFechar: () => void }) {
  const [aberto, setAberto] = useState<number | null>(null);
  return (
    <div className="min-w-56 rounded-md border border-border bg-card py-1 text-sm shadow-lg">
      {itens.map((item, i) => {
        if (item.tipo === "separador") return <div key={i} className="my-1 border-t border-border" />;
        if (item.tipo === "conteudo") return <div key={item.chave}>{item.conteudo}</div>;
        if (item.tipo === "submenu") {
          return (
            <div key={item.rotulo} className="relative" onMouseEnter={() => setAberto(i)} onMouseLeave={() => setAberto(null)}>
              <button
                onClick={() => setAberto(aberto === i ? null : i)}
                className={cn("flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-accent", aberto === i && "bg-accent")}
              >
                <item.icone className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1">{item.rotulo}</span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </button>
              {aberto === i && (
                <div className="absolute left-full top-0 -ml-1 -mt-1 pl-1">
                  <Lista itens={item.itens} onFechar={onFechar} />
                </div>
              )}
            </div>
          );
        }
        return (
          <button
            key={item.rotulo}
            onMouseEnter={() => setAberto(null)}
            onClick={() => {
              onFechar();
              item.onClick();
            }}
            className={cn(
              "flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-accent",
              item.destrutivo && "text-destructive",
            )}
          >
            <item.icone className={cn("h-4 w-4", !item.destrutivo && "text-muted-foreground")} />
            {item.rotulo}
          </button>
        );
      })}
    </div>
  );
}

/// Bloco "Cor da pasta" (vai dentro do submenu Organizar).
export function PaletaCores({ atual, onEscolher }: { atual: string | null | undefined; onEscolher: (cor: string | null) => void }) {
  return (
    <div className="px-3 pb-2 pt-1">
      <p className="mb-2 text-xs text-muted-foreground">Cor da pasta</p>
      <div className="grid grid-cols-8 gap-1.5">
        {CORES_PASTA.map((cor) => (
          <button
            key={cor}
            title={cor}
            onClick={() => onEscolher(atual === cor ? null : cor)}
            className="flex h-5 w-5 items-center justify-center rounded-full ring-offset-1 ring-offset-card hover:ring-2 hover:ring-border"
            style={{ backgroundColor: cor }}
          >
            {atual === cor && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
          </button>
        ))}
      </div>
    </div>
  );
}
