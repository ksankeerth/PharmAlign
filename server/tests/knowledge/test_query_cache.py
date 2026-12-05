"""The query-vector cache. No database: run alone with `pytest --noconftest tests/knowledge/test_query_cache.py`, or with the suite."""
import asyncio
import threading

import pytest

from app.knowledge import search
from app.knowledge.search import forget_query_vectors, query_vector


class CountingEmbedder:
    name = "counting"
    dims = 3

    def __init__(self, fail: bool = False, delay: float = 0.0):
        self.calls = 0
        self.fail = fail
        self.delay = delay
        self.lock = threading.Lock()

    def embed_query(self, texts):
        import time
        time.sleep(self.delay)
        with self.lock:
            self.calls += 1
        if self.fail:
            raise RuntimeError("down")
        return [[float(len(t)), 1.0, 0.0] for t in texts]


@pytest.fixture(autouse=True)
def empty_cache():
    forget_query_vectors()
    yield
    forget_query_vectors()


def test_the_same_text_is_embedded_once():
    embedder = CountingEmbedder()

    async def go():
        first = await query_vector(embedder, "storage conditions")
        second = await query_vector(embedder, "storage conditions")
        other = await query_vector(embedder, "labelling")
        return first, second, other

    first, second, other = asyncio.run(go())
    assert first == second and other != first
    assert embedder.calls == 2


def test_two_searches_of_the_same_text_at_once_share_one_call():
    embedder = CountingEmbedder(delay=0.05)

    async def go():
        return await asyncio.gather(*(query_vector(embedder, "shelf life") for _ in range(4)))

    vectors = asyncio.run(go())
    assert all(v == vectors[0] for v in vectors)
    assert embedder.calls == 1


def test_another_model_does_not_share_vectors():
    a, b = CountingEmbedder(), CountingEmbedder()
    b.name = "other-model"

    async def go():
        await query_vector(a, "x y")
        await query_vector(b, "x y")

    asyncio.run(go())
    assert a.calls == 1 and b.calls == 1


def test_a_failure_is_not_kept():
    broken = CountingEmbedder(fail=True)

    async def go():
        for _ in range(2):
            with pytest.raises(RuntimeError):
                await query_vector(broken, "q")

    asyncio.run(go())
    assert broken.calls == 2


def test_the_cache_keeps_the_newest(monkeypatch):
    monkeypatch.setattr(search, "QUERY_CACHE_SIZE", 2)
    embedder = CountingEmbedder()

    async def go():
        for q in ("a", "b", "a", "c", "a", "b"):
            await query_vector(embedder, q)

    asyncio.run(go())
    assert embedder.calls == 4  # a, b, c, then b again after it was pushed out
