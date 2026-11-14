from pydantic_settings import BaseSettings, SettingsConfigDict
class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env")
    DATABASE_URL: str
    TEST_DATABASE_URL: str = ""
    JWT_SECRET: str = "change-me"
settings = Settings()