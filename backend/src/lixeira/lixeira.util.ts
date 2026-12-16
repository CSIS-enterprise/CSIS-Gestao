import type { PrismaService } from '../prisma/prisma.service';

export type EscopoConteudo =
  { projeto_id: string } | { area_id: string } | { workspace_id: string };

/// Quem pode mandar para a Lixeira, restaurar e mexer no conteúdo de
/// Área/Workspace além do próprio autor.
export const PAPEIS_GESTAO = new Set(['ADMIN', 'LIDER']);

/// Pastas do escopo que estão na Lixeira — as excluídas e tudo abaixo delas
/// (uma pasta excluída leva junto o que tem dentro, como no Drive). O que
/// estiver numa dessas pastas some das listagens sem precisar ser marcado.
export async function pastasNaLixeira(
  prisma: PrismaService,
  escopo: EscopoConteudo,
): Promise<Set<string>> {
  const pastas = await prisma.pasta.findMany({
    where: escopo,
    select: { id: true, pasta_pai_id: true, excluido_em: true },
  });
  const filhas = new Map<string, string[]>();
  for (const p of pastas) {
    if (!p.pasta_pai_id) continue;
    filhas.set(p.pasta_pai_id, [...(filhas.get(p.pasta_pai_id) ?? []), p.id]);
  }
  const resultado = new Set<string>();
  const pendentes = pastas.filter((p) => p.excluido_em).map((p) => p.id);
  for (let id = pendentes.pop(); id; id = pendentes.pop()) {
    if (resultado.has(id)) continue;
    resultado.add(id);
    pendentes.push(...(filhas.get(id) ?? []));
  }
  return resultado;
}

export function escopoDoConteudo(item: {
  projeto_id: string | null;
  area_id: string | null;
  workspace_id: string | null;
}): EscopoConteudo {
  if (item.projeto_id) return { projeto_id: item.projeto_id };
  if (item.area_id) return { area_id: item.area_id };
  if (item.workspace_id) return { workspace_id: item.workspace_id };
  throw new Error('Conteúdo sem projeto/área/workspace.');
}
