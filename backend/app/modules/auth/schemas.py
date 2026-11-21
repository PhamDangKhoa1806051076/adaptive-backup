from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class RegisterIn(BaseModel):
    """Input payload for user registration."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=100)

    @field_validator("password")
    @classmethod
    def validate_password_utf8_bytes(cls, v: str) -> str:
        """Reject passwords exceeding bcrypt's 72 UTF-8 byte limit."""
        if len(v.encode("utf-8")) > 72:
            raise ValueError("Password cannot exceed 72 UTF-8 bytes")
        if not any(ch.isdigit() for ch in v):
            raise ValueError("Password must contain at least one digit")
        return v

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_full_name(cls, v: object) -> object:
        """Trim leading and trailing whitespace before length validation."""
        if isinstance(v, str):
            return v.strip()
        return v


class UserOut(BaseModel):
    """Public user profile returned by authentication endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    role: str
    created_at: datetime


class TokenOut(BaseModel):
    """OAuth2 bearer access token response."""

    access_token: str
    token_type: str = "bearer"
