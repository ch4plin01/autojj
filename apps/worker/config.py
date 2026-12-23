from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    redis_url: str = "redis://localhost:6379/0"
    api_base_url: str = "http://localhost:5000"
    storage_endpoint: str = "http://localhost:9000"
    storage_access_key: str
    storage_secret_key: str
    storage_bucket: str = "autojj-media"
    ffmpeg_threads: int = 4
    ffmpeg_preset: str = "fast"
    max_concurrent_renders: int = 2
    worker_api_key: str

    model_config = {"env_file": ".env", "case_sensitive": False}


settings = Settings()
