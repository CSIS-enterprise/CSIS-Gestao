/// Filtros "Tipo" e "Modificado" da barra do Drive.

export type FiltroTipo = "pastas" | "documentos" | "pdf" | "imagens" | "videos" | "audio" | "planilhas" | "texto" | "compactados";
export type FiltroModificado = "hoje" | "7dias" | "30dias" | "ano" | "ano-passado";

export const TIPOS: { valor: FiltroTipo; rotulo: string }[] = [
  { valor: "pastas", rotulo: "Pastas" },
  { valor: "documentos", rotulo: "Documentos da CSIS" },
  { valor: "pdf", rotulo: "PDFs" },
  { valor: "imagens", rotulo: "Imagens" },
  { valor: "videos", rotulo: "Vídeos" },
  { valor: "audio", rotulo: "Áudio" },
  { valor: "planilhas", rotulo: "Planilhas" },
  { valor: "texto", rotulo: "Texto e Word" },
  { valor: "compactados", rotulo: "Arquivos compactados" },
];

export const PERIODOS: { valor: FiltroModificado; rotulo: string }[] = [
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "7dias", rotulo: "Últimos 7 dias" },
  { valor: "30dias", rotulo: "Últimos 30 dias" },
  { valor: "ano", rotulo: `Este ano (${new Date().getFullYear()})` },
  { valor: "ano-passado", rotulo: `Ano passado (${new Date().getFullYear() - 1})` },
];

const EXTENSOES: Partial<Record<FiltroTipo, RegExp>> = {
  pdf: /\.pdf$/i,
  imagens: /\.(png|jpe?g|gif|webp|bmp|heic|tiff?|svg)$/i,
  videos: /\.(mp4|mov|avi|mkv|webm|3gp)$/i,
  audio: /\.(mp3|wav|ogg|m4a|opus|aac|flac)$/i,
  planilhas: /\.(xlsx?|ods|csv)$/i,
  texto: /\.(docx?|odt|rtf|txt|md)$/i,
  compactados: /\.(zip|rar|7z|tar|gz|tgz|e01|dd|img|iso)$/i,
};

const MIMES: Partial<Record<FiltroTipo, RegExp>> = {
  pdf: /^application\/pdf$/,
  imagens: /^image\//,
  videos: /^video\//,
  audio: /^audio\//,
  planilhas: /(spreadsheet|excel|csv)/,
  texto: /(wordprocessing|msword|opendocument\.text|^text\/)/,
  compactados: /(zip|rar|7z|tar|gzip|compressed)/,
};

export function doTipo(
  filtro: FiltroTipo,
  entrada: { tipo: "pasta" | "documento" | "arquivo"; nome: string; mime?: string },
): boolean {
  if (filtro === "pastas") return entrada.tipo === "pasta";
  if (filtro === "documentos") return entrada.tipo === "documento";
  if (entrada.tipo !== "arquivo") return false;
  return !!(MIMES[filtro]?.test(entrada.mime ?? "") || EXTENSOES[filtro]?.test(entrada.nome));
}

export function doPeriodo(filtro: FiltroModificado, iso: string): boolean {
  const data = new Date(iso);
  const agora = new Date();
  const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const dia = 24 * 60 * 60 * 1000;
  switch (filtro) {
    case "hoje":
      return data >= inicioHoje;
    case "7dias":
      return data.getTime() >= inicioHoje.getTime() - 6 * dia;
    case "30dias":
      return data.getTime() >= inicioHoje.getTime() - 29 * dia;
    case "ano":
      return data.getFullYear() === agora.getFullYear();
    case "ano-passado":
      return data.getFullYear() === agora.getFullYear() - 1;
  }
}

/// Grupos de "Recentes", como o Drive separa: Hoje, Semana passada...
export function grupoRecente(iso: string): string {
  const data = new Date(iso);
  const agora = new Date();
  const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  const dia = 24 * 60 * 60 * 1000;
  if (data.getTime() >= inicioHoje) return "Hoje";
  if (data.getTime() >= inicioHoje - 6 * dia) return "Últimos 7 dias";
  if (data.getMonth() === agora.getMonth() && data.getFullYear() === agora.getFullYear()) return "Neste mês";
  if (data.getFullYear() === agora.getFullYear()) return "Neste ano";
  return "Mais antigos";
}
