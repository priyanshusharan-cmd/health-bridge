"""Application settings, read once from the environment (and the root .env file)."""
from functools import lru_cache
from pathlib import Path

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
    public_url: str = Field('', description='Address people open, used in links. Defaults to the address Render gives the service.')
    cookie_secure: bool = False
    client_ip_header: str = Field('', description='Header your own proxy overwrites with the caller address. Leave empty to use the connection.')
    static_dir: str = ''

    # Sessions and limits
    session_hours: int = 12
    upload_max_bytes: int = 15 * 1024 * 1024

    # Background jobs: run the worker inside the API process (single-service deploys)
    run_worker: bool = True
    jobs_inline: bool = False  # tests: execute jobs synchronously on enqueue

    # Evidence selection
    ai_backend: str = 'extractive'
    ai_base_url: str = 'http://127.0.0.1:11434/v1'
    ai_model: str = 'qwen2.5:7b'
    ai_api_key: str = ''

    # Demo workspace
    demo_enabled: bool = True
    demo_password: str = 'BridgeDemo2026!'

    @field_validator('mongodb_uri', 'redis_url')
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('must not be empty')
        return value.strip()

    @property
    def origins(self) -> list[str]:
        values = [v.strip().rstrip('/') for v in self.cors_origins.split(',') if v.strip()]
        values += [url.rstrip('/') for url in (self.public_url, self.render_external_url) if url]
        return values

    @property
    def is_production(self) -> bool:
        return self.environment == 'production'


@lru_cache
def get_settings() -> Settings:
    return Settings()
