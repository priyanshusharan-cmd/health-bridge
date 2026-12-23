"""Application settings, read once from the environment (and the root .env file)."""

from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / '.env', extra='ignore')

    environment: str = Field('development', description='development | production | test')

    # Data stores
    mongodb_uri: str = 'mongodb://127.0.0.1:27017/?replicaSet=rs0'
    mongodb_database: str = 'healthbridge_clinic'
    redis_url: str = 'redis://127.0.0.1:6379/0'

    # HTTP
    cors_origins: str = 'http://localhost:5173,http://127.0.0.1:5173'
    render_external_url: str = ''
    public_url: str = Field(
        '',
        description='Address people open, used in links. It may be another site than the API, and may have a path. '
        'Defaults to the address Render gives the service.',
    )
    cookie_secure: bool = False
    client_ip_header: str = Field(
        '',
        description='Header your own proxy overwrites with the caller address. Leave empty to use the connection.',
    )
    static_dir: str = ''

    # Signs one-time codes and encrypts authenticator secrets. Production will not start without it.
    secret_key: str = ''

    # Who runs this installation. Shown on the contact page and in the terms and privacy policy.
    operator_name: str = 'HealthBridge'
    contact_email: str = ''
    contact_phone: str = ''
    contact_address: str = ''
    contact_hours: str = ''
    grievance_officer: str = Field('', description='Person who answers privacy complaints')
    emergency_number: str = '112'

    # Used where a clinic or doctor has not chosen their own
    default_timezone: str = 'Asia/Kolkata'

    # Sessions and limits
    session_hours: int = 12
    session_idle_minutes: int = 60
    staff_two_step_default: bool = Field(True, description='New clinics ask their staff for two-step sign-in')
    upload_max_bytes: int = 15 * 1024 * 1024

    # Background jobs: run the worker inside the API process (single-service deploys)
    run_worker: bool = True
    jobs_inline: bool = False  # tests: execute jobs synchronously on enqueue

    # Email for one-time codes, invitations and security notices
    mail_provider: str = Field('', description='smtp | brevo | empty')
    mail_from: str = ''
    mail_from_name: str = 'HealthBridge'
    smtp_host: str = ''
    smtp_port: int = 587
    smtp_username: str = ''
    smtp_password: str = ''
    brevo_api_key: str = ''

    # Evidence selection
    ai_backend: str = Field(
        'extractive', description='extractive (no model) | ollama | rocm | openai-compatible'
    )
    ai_base_url: str = 'http://127.0.0.1:11434/v1'
    ai_model: str = 'qwen2.5:7b'
    ai_api_key: str = ''

    # Demo workspace
    demo_enabled: bool = True

    @field_validator('mongodb_uri', 'redis_url')
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('must not be empty')
        return value.strip()

    @property
    def origins(self) -> list[str]:
        """Sites whose pages may call the API: scheme and host, without the path an address may have."""
        urls = [*self.cors_origins.split(','), self.public_url, self.render_external_url]
        parts = [urlsplit(url.strip()) for url in urls if url.strip()]
        return [f'{part.scheme}://{part.netloc}' for part in parts]

    @property
    def mail_mode(self) -> str:
        return self.mail_provider or ('off' if self.is_production else 'console')

    @property
    def signing_key(self) -> str:
        return self.secret_key or 'development only: production refuses to start without SECRET_KEY'

    def problems(self) -> list[str]:
        """Settings that would leave a real deployment open or broken."""
        out = []
        if self.is_production and len(self.secret_key) < 32:
            out.append(
                'SECRET_KEY must be set to at least 32 random characters. Make one with: openssl rand -hex 32'
            )
        if self.mail_provider not in ('', 'smtp', 'brevo'):
            out.append('MAIL_PROVIDER must be smtp, brevo or empty.')
        if self.ai_backend not in ('extractive', 'ollama', 'rocm', 'openai-compatible'):
            out.append('AI_BACKEND must be extractive, ollama, rocm or openai-compatible.')
        needs = {
            'smtp': {'MAIL_FROM': self.mail_from, 'SMTP_HOST': self.smtp_host},
            'brevo': {'MAIL_FROM': self.mail_from, 'BREVO_API_KEY': self.brevo_api_key},
        }.get(self.mail_provider, {})
        out += [
            f'{name} is missing for MAIL_PROVIDER={self.mail_provider}.'
            for name, value in needs.items()
            if not value
        ]
        return out

    @property
    def is_production(self) -> bool:
        return self.environment == 'production'


@lru_cache
def get_settings() -> Settings:
    return Settings()
