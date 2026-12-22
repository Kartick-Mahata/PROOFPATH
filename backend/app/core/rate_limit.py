from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Callable, Sequence


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter using Python stdlib only."""

    def __init__(
        self,
        *,
        clock: Callable[[], float] | None = None,
        max_buckets: int = 10_000,
    ) -> None:
        self._clock = clock or time.monotonic
        self._max_buckets = max_buckets
        self._lock = threading.Lock()
        self._buckets: dict[str, tuple[deque[float], float]] = {}

    def _evict_expired(self, entries: deque[float], cutoff: float) -> None:
        while entries and entries[0] <= cutoff:
            entries.popleft()

    def _prune_if_needed(self, now: float) -> None:
        if len(self._buckets) < self._max_buckets:
            return
        stale_keys = [
            key
            for key, (entries, window_sec) in self._buckets.items()
            if not entries or entries[-1] <= now - window_sec
        ]
        for key in stale_keys:
            self._buckets.pop(key, None)

        if len(self._buckets) >= self._max_buckets:
            oldest_key = min(
                self._buckets,
                key=lambda k: self._buckets[k][0][-1] if self._buckets[k][0] else 0.0,
            )
            self._buckets.pop(oldest_key, None)

    def check_and_record(
        self,
        key: str,
        *,
        max_attempts: int,
        window_seconds: int,
    ) -> tuple[bool, int]:
        """Check a single key against its sliding window and record if allowed."""
        return self.check_and_record_many([(key, max_attempts, window_seconds)])

    def check_and_record_many(
        self,
        rules: Sequence[tuple[str, int, int]],
    ) -> tuple[bool, int]:
        """Atomically evaluate multiple (key, max_attempts, window_seconds) rules."""
        with self._lock:
            now = self._clock()
            max_retry_after = 0

            for key, max_attempts, window_seconds in rules:
                cutoff = now - window_seconds
                bucket_pair = self._buckets.get(key)
                if bucket_pair is None:
                    continue
                entries, _ = bucket_pair
                self._evict_expired(entries, cutoff)
                if not entries:
                    self._buckets.pop(key, None)
                    continue
                if len(entries) >= max_attempts:
                    retry_after = max(1, math.ceil(entries[0] + window_seconds - now))
                    max_retry_after = max(max_retry_after, retry_after)

            if max_retry_after > 0:
                return False, max_retry_after

            self._prune_if_needed(now)
            for key, _max_attempts, window_seconds in rules:
                bucket_pair = self._buckets.get(key)
                if bucket_pair is None:
                    entries = deque()
                else:
                    entries = bucket_pair[0]
                entries.append(now)
                self._buckets[key] = (entries, float(window_seconds))

            return True, 0

    def reset(self) -> None:
        """Clear all tracked rate-limit buckets (for isolated test fixtures)."""
        with self._lock:
            self._buckets.clear()


auth_rate_limiter = SlidingWindowRateLimiter()
dialect_rate_limiter = SlidingWindowRateLimiter()
