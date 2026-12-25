"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Loader2 } from "lucide-react";
import { normalizeTicker } from "@/lib/format";

type Hit = { symbol: string; name: string | null; tipo: string | null; setor: string | null };

export default function SearchBox({ variant = "compact", placeholder, autoFocus = false }: { variant?: "compact" | "hero"; placeholder?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const term = value.trim();
    if (term.length < 1) {
      setHits([]);
      setOpen(false);
      setLoading(false);
      setError(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(false);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error("search failed");
        const data = (await res.json()) as { results: Hit[] };
        setHits(data.results ?? []);
        setOpen(true);
        setActive(-1);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError(true);
          setHits([]);
          setOpen(true);
        }
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [value]);

  useEffect(() => {
    function onDocClick(ev: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function go(symbol: string) {
    setOpen(false);
    setValue("");
    router.push(`/ativo/${encodeURIComponent(symbol)}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (hits.length) {
        setOpen(true);
        setActive((a) => (a + 1) % hits.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (hits.length) setActive((a) => (a <= 0 ? hits.length - 1 : a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && hits[active]) go(hits[active].symbol);
      else if (hits.length > 0) go(hits[0].symbol);
      else {
        const t = normalizeTicker(value);
        if (t.length >= 4) go(t);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="search-wrap" ref={wrapRef}>
      <div className="search-box">
        {loading ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Search size={16} aria-hidden />}
        <input
          ref={inputRef}
          className="search-input"
          type="search"
          role="combobox"
          aria-label="Buscar ticker ou empresa"
          aria-expanded={open}
          aria-controls="busca-resultados"
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 && hits[active] ? `busca-${hits[active].symbol}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          spellCheck={false}
          placeholder={placeholder ?? "Buscar ticker ou empresa…"}
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase())}
          onFocus={() => value.trim().length >= 1 && setOpen(true)}
          onKeyDown={onKeyDown}
        />
      </div>
      {open && (
        <div className="search-results" id="busca-resultados" role="listbox" aria-label="Resultados da busca">
          {error && <div className="search-empty">Não foi possível buscar agora. Tente novamente.</div>}
          {!error && hits.length === 0 && !loading && (
            <div className="search-empty">
              Nenhum ativo encontrado para “{value.trim()}”. Você pode tentar abrir diretamente <button type="button" className="accent bold" onClick={() => go(normalizeTicker(value))} style={{ background: "none", border: 0, padding: 0 }}>{normalizeTicker(value)}</button>.
            </div>
          )}
          {hits.map((h, i) => (
            <button
              key={h.symbol}
              id={`busca-${h.symbol}`}
              type="button"
              role="option"
              aria-selected={i === active}
              className={`search-result ${i === active ? "active" : ""}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(h.symbol)}
            >
              <span>
                <span className="tick">{h.symbol}</span>
                <span className="nm">{h.name ?? "—"}</span>
              </span>
              <span className="badge badge-muted">{h.tipo ?? h.setor ?? "ativo"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
