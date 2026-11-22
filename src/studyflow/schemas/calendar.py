from datetime import datetime
from typing import Self

from pydantic import BaseModel

from studyflow.timezones import elapsed


class FreeWindow(BaseModel):
    starts_at: datetime
    ends_at: datetime
    minutes: int

    @classmethod
    def between(cls, start: datetime, end: datetime) -> Self:
        """A window from `start` to `end` with its real length in whole minutes."""
        minutes = int(elapsed(start, end).total_seconds() // 60)
        return cls(starts_at=start, ends_at=end, minutes=minutes)
