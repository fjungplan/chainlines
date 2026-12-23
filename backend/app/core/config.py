from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List, Union, Any
import json

PLACEHOLDER_JWT_SECRET = "CHANGE_ME_IN_PRODUCTION_USE_STRONG_RANDOM_SECRET"
MIN_JWT_SECRET_LENGTH = 32


class Settings(BaseSettings):
    """Application settings"""
    
    # Database
    DATABASE_URL: str = "postgresql+asyncpg://cycling:cycling@postgres:5432/cycling_lineage"
    
    # Application
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    PROJECT_NAME: str = "ChainLines"
    PUBLIC_BASE_URL: str = "https://chainlines.cc"
    
    # CORS
    CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
    ]

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Any) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",")]
        elif isinstance(v, str) and v.startswith("["):
            return json.loads(v)
        elif isinstance(v, list):
            # If it's already a list, ensure it's not a nested list like [['a', 'b']]
            if len(v) == 1 and isinstance(v[0], list):
                return v[0]
            return v
        return v

    # Timeline cache
    TIMELINE_CACHE_ENABLED: bool = False
    TIMELINE_CACHE_TTL_SECONDS: int = 300
    # Backend-driven chains & family layouts on GET /api/v1/timeline (GH #71)
    TIMELINE_BACKEND_CHAINS_ENABLED: bool = True

    # Scraper settings
    SCRAPER_ENABLED: bool = False
    SCRAPER_MIN_DELAY: int = 15  # seconds between requests to same domain
    SCRAPER_USER_AGENT: str = "CyclingLineageBot/1.0"
    SCRAPER_INTERVAL: int = 300  # seconds between full cycles
    
    # Auth settings
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:5173/auth/callback"
    
    # Admin settings
    ADMIN_EMAILS: List[str] = []
    
    JWT_SECRET_KEY: str = PLACEHOLDER_JWT_SECRET
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    @model_validator(mode="after")
    def validate_production_jwt_secret(self) -> "Settings":
        if not self.DEBUG:
            secret = self.JWT_SECRET_KEY.strip()
            if not secret or secret == PLACEHOLDER_JWT_SECRET or len(secret) < MIN_JWT_SECRET_LENGTH:
                raise ValueError(
                    f"JWT_SECRET_KEY must be a non-placeholder secret of at least "
                    f"{MIN_JWT_SECRET_LENGTH} characters when DEBUG is False."
                )
        return self
    
    # OAuth scopes
    GOOGLE_SCOPES: List[str] = [
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/userinfo.profile"
    ]
    
    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
        extra="ignore"
    )


settings = Settings()
