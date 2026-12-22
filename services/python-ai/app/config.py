import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    service_name: str = "enterprisex-python-ai"
    ai_enabled: bool = os.getenv("AI_ENABLED", "true").lower() != "false"
    ai_provider: str = os.getenv("AI_PROVIDER", "mock")
    ai_model: str = os.getenv("AI_MODEL", "deterministic-erp-mock-v1")
    ai_base_url: str = os.getenv("AI_BASE_URL", "https://api.openai.com/v1")
    ai_api_key: str = os.getenv("AI_API_KEY", "")
    embedding_version: str = os.getenv("AI_EMBEDDING_MODEL", "deterministic-embed-v1")
    prompt_version: str = os.getenv("AI_PROMPT_VERSION", "v1.2.0")
    internal_service_token: str = os.getenv("INTERNAL_SERVICE_TOKEN", "")
    timeout_seconds: float = float(os.getenv("AI_TIMEOUT_MS", "10000")) / 1000.0
    max_retries: int = int(os.getenv("AI_MAX_RETRIES", "2"))
    max_concurrency: int = int(os.getenv("AI_MAX_CONCURRENCY", "10"))
    daily_cost_budget_usd: float = float(os.getenv("AI_DAILY_COST_BUDGET_USD", "10.0"))


settings = Settings()
