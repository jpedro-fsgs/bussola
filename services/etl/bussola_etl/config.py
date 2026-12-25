from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo

_SRC_ROOT = Path(__file__).resolve().parents[3]
# Em imagem Docker o pacote fica em site-packages; BUSSOLA_ROOT aponta para /app (contém db/migrations e data/).
ROOT = Path(os.environ.get("BUSSOLA_ROOT", str(_SRC_ROOT)))
TZ = ZoneInfo("America/Sao_Paulo")


def _load_dotenv(path: Path) -> None:
    """Carrega .env simples (KEY=VALUE) sem sobrescrever variáveis já definidas."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


_load_dotenv(ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    database_url: str = os.environ.get("DATABASE_URL", "postgresql://bussola@127.0.0.1:5433/bussola")
    data_dir: Path = Path(os.environ.get("BUSSOLA_DATA_DIR", str(ROOT / "data")))
    brapi_token: str = os.environ.get("BRAPI_TOKEN", "").strip()
    user_agent: str = "Bussola/1.0 (pessoal)"
    timeout: float = float(os.environ.get("BUSSOLA_HTTP_TIMEOUT", "30"))
    local_user: str = "local"

    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def quarentena_dir(self) -> Path:
        return self.data_dir / "quarentena"


settings = Settings()
