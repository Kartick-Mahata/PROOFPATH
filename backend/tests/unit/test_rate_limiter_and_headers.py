from __future__ import annotations

import threading

from app.core.rate_limit import SlidingWindowRateLimiter


def test_sliding_window_blocks_and_recovers_with_fake_clock() -> None:
    now = 100.0
    limiter = SlidingWindowRateLimiter(clock=lambda: now)

    for _ in range(3):
        allowed, retry_after = limiter.check_and_record(
            "login:127.0.0.1:user@example.com",
            max_attempts=3,
            window_seconds=60,
        )
        assert allowed is True
        assert retry_after == 0

    blocked, retry_after = limiter.check_and_record(
        "login:127.0.0.1:user@example.com",
        max_attempts=3,
        window_seconds=60,
    )
    assert blocked is False
    assert retry_after == 60

    # Advancing half the window lowers Retry-After without unlocking early.
    now = 135.2
    blocked_mid, retry_mid = limiter.check_and_record(
        "login:127.0.0.1:user@example.com",
        max_attempts=3,
        window_seconds=60,
    )
    assert blocked_mid is False
    assert retry_mid == 25

    # Advancing past the full 60s window expires prior attempts cleanly.
    now = 160.1
    allowed_after, retry_zero = limiter.check_and_record(
        "login:127.0.0.1:user@example.com",
        max_attempts=3,
        window_seconds=60,
    )
    assert allowed_after is True
    assert retry_zero == 0


def test_atomic_multi_rule_isolation_and_pruning() -> None:
    now = 10.0
    limiter = SlidingWindowRateLimiter(clock=lambda: now, max_buckets=3)

    # Exhaust secondary IP bucket cleanly without touching primary user_b bucket.
    for idx in range(2):
        ok, _ = limiter.check_and_record_many(
            [
                (f"login:10.0.0.1:user{idx}@example.com", 5, 60),
                ("login_ip:10.0.0.1", 2, 60),
            ]
        )
        assert ok is True

    allowed, retry = limiter.check_and_record_many(
        [
            ("login:10.0.0.1:user_b@example.com", 5, 60),
            ("login_ip:10.0.0.1", 2, 60),
        ]
    )
    assert allowed is False
    assert retry == 60

    # Blocking on IP rule must NOT have polluted user_b's personal bucket.
    user_b_ok, _ = limiter.check_and_record(
        "login:10.0.0.1:user_b@example.com",
        max_attempts=5,
        window_seconds=60,
    )
    assert user_b_ok is True

    # Reset clears all tracked keys.
    limiter.reset()
    allowed_after_reset, _ = limiter.check_and_record(
        "login_ip:10.0.0.1",
        max_attempts=2,
        window_seconds=60,
    )
    assert allowed_after_reset is True


def test_rate_limiter_thread_safety_under_concurrent_calls() -> None:
    limiter = SlidingWindowRateLimiter()
    results: list[bool] = []
    lock = threading.Lock()

    def _worker() -> None:
        ok, _ = limiter.check_and_record(
            "concurrent:key",
            max_attempts=5,
            window_seconds=60,
        )
        with lock:
            results.append(ok)

    threads = [threading.Thread(target=_worker) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert len(results) == 20
    assert results.count(True) == 5
    assert results.count(False) == 15
