"""Avaliação de alertas locais (sem envio de e-mail; estado visível em /watchlist)."""
from __future__ import annotations

from typing import Any


def evaluate_alert(kind: str, params: dict[str, Any] | None, ctx: dict[str, Any]) -> dict[str, Any]:
    """Retorna {triggered, value, message}.

    ctx esperado: close, bazin_teto, dy (fração decimal), provento_recente (bool), data.
    params:
      - preco_acima / preco_abaixo: {"limite": número}
      - dy_acima: {"valor": percentual (ex.: 6 para 6%)}
      - preco_teto: {} (usa Bazin 6% do snapshot) ou {"teto": número}
      - provento_anunciado: {} (usa evento recente) ou {"dias": n}
    """
    p = params or {}
    try:
        if kind in ("preco_acima", "preco_abaixo"):
            limite = float(p.get("limite"))
            close = ctx.get("close")
            if close is None:
                return {"triggered": False, "value": None, "message": "Preço indisponível"}
            close = float(close)
            if kind == "preco_acima":
                on = close >= limite
                msg = f"Fechamento R$ {close:.2f} {'≥' if on else '<'} limite R$ {limite:.2f}"
            else:
                on = close <= limite
                msg = f"Fechamento R$ {close:.2f} {'≤' if on else '>'} limite R$ {limite:.2f}"
            return {"triggered": bool(on), "value": close, "message": msg}

        if kind == "preco_teto":
            teto = p.get("teto", ctx.get("bazin_teto"))
            close = ctx.get("close")
            if teto is None or close is None:
                return {"triggered": False, "value": None, "message": "Preço-teto de Bazin indisponível"}
            on = float(close) <= float(teto)
            return {"triggered": bool(on), "value": float(close),
                    "message": f"Fechamento R$ {float(close):.2f} {'≤' if on else '>'} preço-teto R$ {float(teto):.2f}"}

        if kind == "dy_acima":
            alvo = float(p.get("valor"))
            dy = ctx.get("dy")
            if dy is None:
                return {"triggered": False, "value": None, "message": "DY indisponível"}
            dy_pct = float(dy) * 100.0
            on = dy_pct >= alvo
            return {"triggered": bool(on), "value": dy_pct, "message": f"DY 12m {dy_pct:.2f}% {'≥' if on else '<'} alvo {alvo:.2f}%"}

        if kind == "provento_anunciado":
            on = bool(ctx.get("provento_recente"))
            return {"triggered": on, "value": None,
                    "message": "Provento recente/agendado encontrado" if on else "Nenhum provento recente/agendado"}

        return {"triggered": False, "value": None, "message": f"Tipo de alerta desconhecido: {kind}"}
    except (TypeError, ValueError):
        return {"triggered": False, "value": None, "message": "Parâmetros inválidos para o alerta"}
