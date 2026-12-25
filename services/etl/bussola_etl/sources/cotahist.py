"""Parser do COTAHIST da B3 (arquivo de 245 bytes, latin-1)."""
from __future__ import annotations

import io
import zipfile
from datetime import date, datetime
from pathlib import Path
from typing import Iterator

# Códigos BDI aceitos para o universo da Bússola (à vista):
# 02 = ações/units/ETFs lote padrão; 12 = FIIs; 14 = ETFs (confirmado por inspeção
# da COTAHIST_A2025: BOVA11/IVVB11 aparecem em 14, FIIs em 12, ações em 02).
BDI_ACOES = "02"
BDI_FIIS = "12"
BDI_ETFS = "14"
BDI_UNIVERSO = {BDI_ACOES, BDI_FIIS, BDI_ETFS}
TPMERC_VISTA = "010"


def _int(s: str) -> int:
    s = s.strip()
    return int(s) if s else 0


def _price(s: str, fatcot: int) -> float | None:
    s = s.strip()
    if not s:
        return None
    # (11)V99 → divide por 100; FATCOT=1000 → lote de mil, normaliza ÷1000
    return (int(s) / 100.0) / (fatcot or 1)


def parse_cotahist_line(raw: bytes | str) -> dict | None:
    """Interpreta uma linha de 245 caracteres. Retorna None para header/trailer."""
    if isinstance(raw, bytes):
        line = raw.decode("latin-1")
    else:
        line = raw
    line = line.rstrip("\r\n")
    if len(line) < 245:
        line = line.ljust(245)
    tipreg = line[0:2]
    if tipreg != "01":
        return None
    fatcot = _int(line[210:217]) or 1
    data_s = line[2:10]
    d = date(int(data_s[0:4]), int(data_s[4:6]), int(data_s[6:8]))
    codbdi = line[10:12]
    symbol = line[12:24].strip().upper()
    return {
        "symbol": symbol,
        "date": d,
        "bdi": codbdi,
        "tpmerc": line[24:27],
        "name": line[27:39].strip(),
        "espec": line[39:49].strip(),
        "prazo": line[49:52].strip(),
        "moeda": line[52:56].strip(),
        "open": _price(line[56:69], fatcot),
        "high": _price(line[69:82], fatcot),
        "low": _price(line[82:95], fatcot),
        "avg": _price(line[95:108], fatcot),
        "close": _price(line[108:121], fatcot),
        "bid": _price(line[121:134], fatcot),
        "ask": _price(line[134:147], fatcot),
        "trades": _int(line[147:152]),
        "quantity": _int(line[152:170]),
        "volume_fin": _int(line[170:188]) / 100.0,
        "isin": line[230:242].strip().upper(),
        "fatcot": fatcot,
    }


def _iter_zip_lines(path: Path) -> Iterator[bytes]:
    """Lê o membro COTAHIST*.TXT (ou primeiro .TXT) do ZIP sem carregar tudo."""
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if n.lower().endswith(".txt")]
        if not names:
            # alguns ZIPs podem conter o arquivo sem extensão .txt
            names = [n for n in z.namelist() if not n.endswith("/")]
        if not names:
            raise ValueError(f"ZIP sem arquivo de dados: {path}")
        with z.open(names[0]) as f:
            for line in io.BufferedReader(f, buffer_size=1024 * 256):
                yield line


def iter_cotahist(
    path: Path,
    *,
    start: date | None = None,
    end: date | None = None,
    bdis: set[str] | None = None,
    tpmerc: str | None = TPMERC_VISTA,
    exclude_fractional: bool = True,
) -> Iterator[dict]:
    """Itera cotações do COTAHIST. Filtros opcionais de data/BDI/mercado."""
    bdis = BDI_UNIVERSO if bdis is None else bdis
    for raw in _iter_zip_lines(path):
        if len(raw) < 245:
            continue
        if raw[0:2] != b"01":
            continue
        # filtro rápido antes de decodificar tudo
        if raw[24:27].decode("latin-1") != (tpmerc or "010"):
            continue
        if raw[10:12].decode("latin-1") not in bdis:
            continue
        row = parse_cotahist_line(raw)
        if row is None:
            continue
        if exclude_fractional and row["symbol"].endswith("F"):
            continue
        if start and row["date"] < start:
            continue
        if end and row["date"] > end:
            continue
        yield row


def parse_cotahist_file(path: Path, **kw) -> list[dict]:
    return list(iter_cotahist(path, **kw))
