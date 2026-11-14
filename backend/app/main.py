from fastapi import FastAPI, Depends
from sqlalchemy import text
from app.core.db import get_db
app = FastAPI(title="Adaptive Edu API")
@app.get("/health")
def health(db=Depends(get_db)):
    db.execute(text("select 1"))
    return {"status": "ok", "db": "ok"}