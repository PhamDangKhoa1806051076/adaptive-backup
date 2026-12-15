from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.modules.admissions.router import router as admissions_router
from app.modules.advising.router import router as advising_router
from app.modules.ai.router import router as ai_router
from app.modules.ai.worker import worker
from app.modules.auth.router import router as auth_router
from app.modules.content.router import router as content_router
from app.modules.learning.router import router as learning_router
from app.modules.plan.router import router as plan_router
from app.modules.practice.router import router as practice_router
from app.modules.profile.router import router as profile_router
from app.modules.support.router import router as support_router
from app.modules.track.router import router as track_router
from app.modules.tutor import indexer as tutor_indexer
from app.modules.tutor.router import router as tutor_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Luồng nền chạy các lần gọi AI đang chờ (tắt bằng AI_WORKER=false)
    if settings.AI_WORKER:
        worker.start()
    # Kho tri thức cho gia sư: đồng bộ với bài giảng hiện có, nhúng đoạn mới (tắt: TUTOR_AUTO_INDEX)
    if settings.TUTOR_AUTO_INDEX:
        tutor_indexer.start()
    yield
    if settings.AI_WORKER:
        worker.stop()


app = FastAPI(title="Adaptive Edu API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,  # token gửi qua header Authorization, không dùng cookie
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(content_router)
app.include_router(learning_router)
app.include_router(practice_router)
app.include_router(profile_router)
app.include_router(ai_router)
app.include_router(plan_router)
app.include_router(track_router)
app.include_router(tutor_router)
app.include_router(advising_router)
app.include_router(admissions_router)
app.include_router(support_router)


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
