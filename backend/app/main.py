from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.modules.analytics.router import router as analytics_router
from app.modules.auth.router import router as auth_router
from app.modules.bkt.router import router as bkt_router
from app.modules.content.router import router as content_router
from app.modules.goals.router import router as goals_router
from app.modules.lessons.router import router as lessons_router
from app.modules.path.router import router as path_router
from app.modules.practice.router import router as practice_router

app = FastAPI(title="Adaptive Edu API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,  # token gửi qua header Authorization, không dùng cookie
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(content_router)
app.include_router(lessons_router)
app.include_router(practice_router)
app.include_router(bkt_router)
app.include_router(path_router)
app.include_router(analytics_router)
app.include_router(goals_router)


@app.get("/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("select 1"))
    except SQLAlchemyError:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "error", "db": "down"},
        )
    return {"status": "ok", "db": "ok"}
