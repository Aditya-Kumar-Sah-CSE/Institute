import logging
import httpx

logger = logging.getLogger(__name__)


class HttpClientManager:
    """Shared async HTTPX connection pool for upstream Judge0/Wandbox/OAuth calls."""

    def __init__(self) -> None:
        self._client: httpx.AsyncClient | None = None

    async def startup(self) -> None:
        if self._client is None:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(connect=3.0, read=10.0, write=5.0, pool=5.0),
                limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
                http2=False,
            )
            logger.info("Shared async HTTPX connection pool initialized.")

    async def shutdown(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None
            logger.info("Shared async HTTPX connection pool closed.")

    @property
    def client(self) -> httpx.AsyncClient:
        if self._client is None:
            raise RuntimeError("HttpClientManager is not started.")
        return self._client

