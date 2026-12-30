import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BASE_DIR / ".env")


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    app_env: str = os.getenv("APP_ENV", "development").strip().lower()
    demo_mode: bool = _parse_bool(os.getenv("CIVICLENS_DEMO_MODE"), True)

    # MongoDB Atlas / MongoDB configuration
    mongodb_uri: str = os.getenv("MONGODB_URI", "").strip()
    database_name: str = os.getenv("DATABASE_NAME", "civiclens").strip() or "civiclens"

    frontend_origin: str = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173").rstrip("/")
    cors_origins: tuple[str, ...] = tuple(
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
        if origin.strip()
    )

    cookie_secure: bool = _parse_bool(
        os.getenv("COOKIE_SECURE"),
        default=os.getenv("APP_ENV", "development").strip().lower() == "production",
    )
    cookie_samesite: str = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
    session_cookie_name: str = os.getenv("SESSION_COOKIE_NAME", "civiclens_session")
    csrf_cookie_name: str = os.getenv("CSRF_COOKIE_NAME", "civiclens_csrf")

    session_ttl_hours: int = int(os.getenv("SESSION_TTL_HOURS", "24"))
    remember_session_ttl_days: int = int(os.getenv("REMEMBER_SESSION_TTL_DAYS", "30"))
    invitation_ttl_hours: int = int(os.getenv("INVITATION_TTL_HOURS", "72"))
    password_reset_ttl_minutes: int = int(os.getenv("PASSWORD_RESET_TTL_MINUTES", "30"))

    expose_dev_email_links: bool = _parse_bool(os.getenv("EXPOSE_DEV_EMAIL_LINKS"), False)

    bootstrap_admin_email: str = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    bootstrap_admin_password: str = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "")
    bootstrap_admin_name: str = os.getenv("BOOTSTRAP_ADMIN_NAME", "Platform Administrator").strip()

    smtp_host: str = os.getenv("SMTP_HOST", "").strip()
    smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
    smtp_user: str = os.getenv("SMTP_USER", "").strip()
    smtp_password: str = os.getenv("SMTP_PASSWORD", "")
    smtp_from: str = os.getenv("SMTP_FROM", "").strip()
    smtp_use_tls: bool = _parse_bool(os.getenv("SMTP_USE_TLS"), True)

    upload_dir: Path = Path(os.getenv("UPLOAD_DIR", str(BASE_DIR / "uploads"))).resolve()
    max_upload_bytes: int = int(os.getenv("MAX_UPLOAD_MB", "5")) * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def smtp_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)


settings = Settings()
