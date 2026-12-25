from datetime import date
from pathlib import Path

import pytest

from bussola_etl.sources.cotahist import BDI_UNIVERSO, parse_cotahist_line, iter_cotahist
from bussola_etl.config import ROOT

FIXTURE = "012025012002PETR4       010PETROBRAS   PN      N2   R$  000000000372200000000037430000000003711000000000372700000000037290000000003728000000000372932827000000000013912800000000051863077300000000000000009999123100000010000000000000BRPETRACNPR6216"


def test_fixture_petr4_20_01_2025():
    assert len(FIXTURE) == 245
    r = parse_cotahist_line(FIXTURE)
    assert r is not None
    assert r["symbol"] == "PETR4"
    assert r["date"] == date(2025, 1, 20)
    assert r["bdi"] == "02"
    assert r["tpmerc"] == "010"
    assert r["open"] == 37.22
    assert r["high"] == 37.43
    assert r["low"] == 37.11
    assert r["avg"] == 37.27
    assert r["close"] == 37.29
    assert r["bid"] == 37.28
    assert r["ask"] == 37.29
    assert r["trades"] == 32827
    assert r["quantity"] == 13912800
    assert r["volume_fin"] == 518630773.00
    assert r["isin"] == "BRPETRACNPR6"
    assert r["fatcot"] == 1


def test_header_trailer_ignored():
    assert parse_cotahist_line("00" + " " * 243) is None
    assert parse_cotahist_line("99" + " " * 243) is None


def test_fatcot_1000_normaliza_preco():
    line = list(FIXTURE)
    # posições 211-217 (1-based) → índices 210:217
    line[210:217] = list("0001000")
    r = parse_cotahist_line("".join(line))
    assert r["fatcot"] == 1000
    assert r["close"] == pytest.approx(37.29 / 1000, abs=1e-9)


@pytest.mark.skipif(not (ROOT / "data/raw/b3/cotahist/COTAHIST_A2025.zip").exists(), reason="COTAHIST_A2025 ausente")
def test_cotahist_real_petr4():
    rows = []
    for r in iter_cotahist(ROOT / "data/raw/b3/cotahist/COTAHIST_A2025.zip"):
        if r["symbol"] == "PETR4" and r["date"] == date(2025, 1, 20):
            rows.append(r)
    assert len(rows) == 1
    r = rows[0]
    assert r["close"] == 37.29
    assert r["volume_fin"] == 518630773.00
    assert r["trades"] == 32827
    assert r["quantity"] == 13912800
