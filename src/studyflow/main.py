from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from studyflow.routers.auth import router as auth_router
from studyflow.routers.calendar import router as calendar_router
from studyflow.routers.home import router as home_router
from studyflow.routers.series import router as series_router
from studyflow.routers.subjects import router as subjects_router
from studyflow.routers.tasks import router as tasks_router
from studyflow.routers.time_blocks import router as time_blocks_router

STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI()
app.include_router(auth_router, prefix="/api/v1")
app.include_router(subjects_router, prefix="/api/v1")
app.include_router(tasks_router, prefix="/api/v1")
app.include_router(series_router, prefix="/api/v1")
app.include_router(time_blocks_router, prefix="/api/v1")
app.include_router(calendar_router, prefix="/api/v1")
app.include_router(home_router, prefix="/api/v1")


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# The frontend. This must stay the LAST line that registers routes: a mount
# on "/" matches every path, so anything registered after it would never run.
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
