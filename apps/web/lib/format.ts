const nf = (digits: number) =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function fmtNum(value: unknown, digits = 2): string {
  const n = toNumber(value);
  return n === null ? "N/A" : nf(digits).format(n);
}

export function fmtBRL(value: unknown, digits = 2): string {
  const n = toNumber(value);
  if (n === null) return "N/A";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function fmtCompactBRL(value: unknown): string {
  const n = toNumber(value);
  if (n === null) return "N/A";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}R$ ${nf(2).format(abs / 1e12)} tri`;
  if (abs >= 1e9) return `${sign}R$ ${nf(2).format(abs / 1e9)} bi`;
  if (abs >= 1e6) return `${sign}R$ ${nf(1).format(abs / 1e6)} mi`;
  if (abs >= 1e3) return `${sign}R$ ${nf(1).format(abs / 1e3)} mil`;
  return fmtBRL(n, 2);
}

export function fmtCompactNumber(value: unknown): string {
  const n = toNumber(value);
  if (n === null) return "N/A";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${nf(1).format(n / 1e12)} tri`;
  if (abs >= 1e9) return `${nf(1).format(n / 1e9)} bi`;
  if (abs >= 1e6) return `${nf(1).format(n / 1e6)} mi`;
  if (abs >= 1e3) return `${nf(1).format(n / 1e3)} mil`;
  return nf(0).format(n);
}

export function fmtPct(value: unknown, digits = 2): string {
  const n = toNumber(value);
  return n === null ? "N/A" : `${nf(digits).format(n * 100)}%`;
}

export function fmtPctPoints(value: unknown, digits = 2): string {
  const n = toNumber(value);
  return n === null ? "N/A" : `${nf(digits).format(n)}%`;
}

export function fmtSignedPct(value: unknown, digits = 2): string {
  const n = toNumber(value);
  if (n === null) return "N/A";
  return `${n > 0 ? "+" : ""}${nf(digits).format(n)}%`;
}

export function fmtRatio(value: unknown, digits = 2): string {
  const n = toNumber(value);
  return n === null ? "N/A" : `${nf(digits).format(n)}×`;
}

export function fmtDate(value: unknown): string {
  if (!value) return "N/A";
  if (typeof value === "string") {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "N/A";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function fmtDateTime(value: unknown): string {
  if (!value) return "N/A";
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "N/A";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

export function fmtIsoDateTimeShort(value: unknown): string {
  if (!value) return "N/A";
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "N/A";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

export function signClass(n: number | null | undefined): "pos" | "neg" | "neutral" {
  if (n === null || n === undefined || !Number.isFinite(n) || n === 0) return "neutral";
  return n > 0 ? "pos" : "neg";
}

export function normalizeTicker(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function csvNumber(value: unknown, digits = 2): string {
  const n = toNumber(value);
  return n === null ? "" : nf(digits).format(n);
}
