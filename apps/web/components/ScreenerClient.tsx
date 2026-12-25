"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type SortingState,
} from "@tanstack/react-table";
import { Download, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import type { ScreenerRow } from "@/lib/queries";
import { fmtBRL, fmtCompactBRL, fmtPct, fmtRatio } from "@/lib/format";
import { applyScreener, csvScreener, EMPTY_FILTERS, FILTER_LABELS, PRESETS, activeFilterCount, type ScreenerFilters } from "@/lib/screener";

const col = createColumnHelper<ScreenerRow>();

function Num({ v, fmt, tone }: { v: number | null | undefined; fmt: (n: number) => string; tone?: "pos" | "neg" | null }) {
  if (v === null || v === undefined) return <span className="na" title="Sem dado público ou não se aplica; veja a ficha do ativo.">N/A</span>;
  return <span className={tone ?? ""}>{fmt(v)}</span>;
}

const COLUMNS = [
  col.accessor("symbol", {
    header: "Ativo",
    cell: (info) => (
      <Link href={`/ativo/${info.row.original.symbol}`} className="nowrap">
        <span className="tick">{info.getValue()}</span>
        <span className="cell-sub">{info.row.original.name ?? info.row.original.short_name ?? "—"} · {info.row.original.setor}</span>
      </Link>
    ),
  }),
  col.accessor("preco", { header: "Preço", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtBRL(n)} /> }),
  col.accessor("pl", { header: "P/L", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtRatio(n)} /> }),
  col.accessor("pvp", { header: "P/VP", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtRatio(n)} /> }),
  col.accessor("dy", { header: "DY 12m", cell: (i) => <span title={i.row.original.dy_aproximado ? "Aproximado (CVM, sem eventos por ação)" : undefined}><Num v={i.getValue()} fmt={(n) => fmtPct(n)} />{i.row.original.dy_aproximado && i.getValue() !== null ? <span className="tiny muted"> ≈</span> : null}</span> }),
  col.accessor("payout", { header: "Payout", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtPct(n)} /> }),
  col.accessor("roe", { header: "ROE", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtPct(n)} tone={i.getValue() !== null && (i.getValue() as number) < 0 ? "neg" : null} /> }),
  col.accessor("roic", { header: "ROIC", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtPct(n)} /> }),
  col.accessor("ev_ebitda", { header: "EV/EBITDA", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtRatio(n)} /> }),
  col.accessor("div_liquida_ebitda", { header: "Dív. líq./EBITDA", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtRatio(n)} tone={i.getValue() !== null && (i.getValue() as number) > 3 ? "neg" : null} /> }),
  col.accessor("margem_liquida", { header: "Margem líq.", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtPct(n)} /> }),
  col.accessor("f_score", { header: "F-Score", cell: (i) => <Num v={i.getValue()} fmt={(n) => `${n}/9`} tone={i.getValue() !== null && (i.getValue() as number) <= 3 ? "neg" : i.getValue() !== null && (i.getValue() as number) >= 7 ? "pos" : null} /> }),
  col.accessor("market_cap", { header: "Market cap", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtCompactBRL(n)} /> }),
  col.accessor("graham_number", { header: "Graham Number", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtCompactBRL(n)} /> }),
  col.accessor("bazin_teto", { header: "Bazin 6%", cell: (i) => <Num v={i.getValue()} fmt={(n) => fmtCompactBRL(n)} /> }),
  col.accessor("defensivos_aprovados", { header: "Defensivos", cell: (i) => i.getValue() === null || i.getValue() === undefined ? <span className="na">N/A</span> : <span title="Critérios defensivos de Graham aprovados">{i.getValue()}/7</span> }),
];

export default function ScreenerClient({ rows }: { rows: ScreenerRow[] }) {
  const [filters, setFilters] = useState<ScreenerFilters>({ ...EMPTY_FILTERS });
  const [sorting, setSorting] = useState<SortingState>([{ id: "market_cap", desc: true }]);
  const setores = useMemo(() => [...new Set(rows.map((r) => r.setor))].sort((a, b) => a.localeCompare(b, "pt-BR")), [rows]);
  const filtered = useMemo(() => applyScreener(rows, filters), [rows, filters]);
  const activeCount = activeFilterCount(filters);
  const table = useReactTable({
    data: filtered, columns: COLUMNS, state: { sorting }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });

  function set<K extends keyof ScreenerFilters>(key: K, value: string) {
    setFilters((f) => ({ ...f, [key]: value }));
  }
  function applyPreset(p: (typeof PRESETS)[number]) {
    setFilters({ ...EMPTY_FILTERS, ...p.filters });
  }
  const activePreset = PRESETS.find((p) => {
    const target = { ...EMPTY_FILTERS, ...p.filters };
    return (Object.keys(EMPTY_FILTERS) as (keyof ScreenerFilters)[]).every((k) => (k === "setor" ? filters.setor === "todos" || filters.setor === "" : filters[k] === target[k]));
  });
  const activeChips = (Object.keys(filters) as (keyof ScreenerFilters)[]).filter((k) => (k === "setor" ? filters.setor !== "todos" && filters.setor !== "" : filters[k].trim() !== ""));

  function exportCsv() {
    const ordered = table.getRowModel().rows.map((r) => r.original);
    const blob = new Blob([csvScreener(ordered)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bussola-screener-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const fields: { key: keyof ScreenerFilters; placeholder: string }[] = [
    { key: "plMin", placeholder: "ex.: 0" }, { key: "plMax", placeholder: "ex.: 10" },
    { key: "pvpMin", placeholder: "ex.: 0" }, { key: "pvpMax", placeholder: "ex.: 1,5" },
    { key: "dyMin", placeholder: "ex.: 6" }, { key: "payoutMax", placeholder: "ex.: 100" },
    { key: "roeMin", placeholder: "ex.: 15" }, { key: "roicMin", placeholder: "ex.: 12" },
    { key: "evEbitdaMax", placeholder: "ex.: 8" }, { key: "dlEbitdaMax", placeholder: "ex.: 2" },
    { key: "margemMin", placeholder: "ex.: 10" }, { key: "fScoreMin", placeholder: "ex.: 7" },
    { key: "marketCapMinBi", placeholder: "ex.: 10" }, { key: "liquidezMin", placeholder: "ex.: 1,5" },
    { key: "grahamMin", placeholder: "ex.: 5" },
  ];

  return (
    <div className="stack">
      <section className="panel" aria-labelledby="filtros-title">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Filtros combináveis</div>
            <h2 className="panel-title" id="filtros-title">Monte o universo de estudo</h2>
          </div>
          <div className="row" style={{ gap: 7 }}>
            <span className="badge badge-muted"><SlidersHorizontal size={12} aria-hidden /> {activeCount} filtro(s) ativo(s)</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFilters({ ...EMPTY_FILTERS })}><RotateCcw size={13} aria-hidden /> Limpar</button>
          </div>
        </div>
        <div className="panel-body stack-sm">
          <div className="chip-row" role="group" aria-label="Presets de filtro">
            <span className="tiny muted" style={{ alignSelf: "center", marginRight: 2 }}>Presets:</span>
            {PRESETS.map((p) => (
              <button key={p.key} type="button" className={`chip ${activePreset?.key === p.key ? "active" : ""}`} onClick={() => applyPreset(p)} title={p.description} aria-pressed={activePreset?.key === p.key}>
                {p.label}
              </button>
            ))}
            {activePreset && <span className="tiny muted" style={{ alignSelf: "center" }}>{activePreset.description}</span>}
          </div>
          <div className="form-grid">
            {fields.map((f) => (
              <label className="field" key={f.key}>
                <span className="label">{FILTER_LABELS[f.key]}</span>
                <input className="input" type="text" inputMode="decimal" placeholder={f.placeholder} value={filters[f.key]} onChange={(e) => set(f.key, e.target.value)} aria-label={FILTER_LABELS[f.key]} />
              </label>
            ))}
            <label className="field">
              <span className="label">Setor</span>
              <select className="select" value={filters.setor} onChange={(e) => set("setor", e.target.value)} aria-label="Setor">
                <option value="todos">Todos os setores</option>
                {setores.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          {activeChips.length > 0 && (
            <div className="chip-row" aria-label="Filtros ativos">
              {activeChips.map((k) => (
                <span key={k} className="chip active">
                  {FILTER_LABELS[k]}: {filters[k]}
                  <button type="button" aria-label={`Remover filtro ${FILTER_LABELS[k]}`} onClick={() => set(k, k === "setor" ? "todos" : "")}><X size={12} aria-hidden /></button>
                </span>
              ))}
            </div>
          )}
          <p className="tiny muted">Campos vazios não filtram. Ao preencher um campo, ativos sem dado válido (<span className="na">N/A</span>) ficam de fora — não tratamos ausência como zero. DY, payout, ROE, ROIC e margem são informados em pontos percentuais (ex.: 6 = 6%).</p>
        </div>
      </section>

      <section aria-labelledby="resultado-title">
        <div className="section-head" style={{ marginTop: 6 }}>
          <div>
            <div className="eyebrow">Resultado</div>
            <h2 id="resultado-title">{filtered.length} de {rows.length} ativos elegíveis</h2>
            <p>Universo: ações e units com empresa no FCA/CVM, DFP processada e preço de fechamento. Ordenação por coluna; setas indicam a direção. “≈” no DY indica aproximação pela DFC (sem eventos por ação).</p>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={exportCsv} disabled={filtered.length === 0}><Download size={14} aria-hidden /> Exportar CSV ({filtered.length})</button>
          </div>
        </div>
        <div className="panel">
          {filtered.length === 0 ? (
            <div className="empty-state" style={{ border: 0 }}>
              <h3>Nenhum ativo atende a todos os filtros</h3>
              <p>Remova um filtro ou use “Limpar”. Lembre-se de que ativos sem o dado exigido ficam fora quando o filtro correspondente está preenchido.</p>
              <button type="button" className="btn btn-sm" onClick={() => setFilters({ ...EMPTY_FILTERS })}>Limpar filtros</button>
            </div>
          ) : (
            <div className="table-wrap" tabIndex={0}>
              <table className="data compact">
                <thead>
                  {table.getHeaderGroups().map((hg) => (
                    <tr key={hg.id}>
                      {hg.headers.map((h, idx) => {
                        const sorted = h.column.getIsSorted();
                        return (
                          <th key={h.id} scope="col" className={`${idx > 0 ? "num" : ""} sortable`} style={idx === 0 ? { position: "sticky", left: 0, zIndex: 2 } : undefined} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}>
                            {h.isPlaceholder ? null : (
                              <button type="button" onClick={h.column.getToggleSortingHandler()} style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit", cursor: "pointer", whiteSpace: "nowrap" }} title={`Ordenar por ${String(h.column.columnDef.header)}`}>
                                {flexRender(h.column.columnDef.header, h.getContext())}
                                <span aria-hidden className={sorted ? "accent" : "muted"}>{sorted === "asc" ? " ▲" : sorted === "desc" ? " ▼" : " ↕"}</span>
                              </button>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((row, rIdx) => (
                    <tr key={row.id}>
                      {row.getVisibleCells().map((cell, cIdx) => (
                        <td key={cell.id} className={cIdx > 0 ? "num nowrap" : ""} style={cIdx === 0 ? { position: "sticky", left: 0, zIndex: 1, background: rIdx % 2 ? "var(--surface)" : "var(--surface)" } : undefined}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="panel-body" style={{ paddingTop: 12 }}>
            <p className="tiny muted">Dados: CVM DFP (último exercício disponível) e COTAHIST/B3 para preço. “N/A” = sem dado público ou não se aplica (ex.: EV/EBITDA de bancos). Múltiplos não são recomendação; combine com a leitura da ficha e das premissas em <Link href="/como-calculamos" className="accent">Como calculamos</Link>.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
