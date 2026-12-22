# Study notes · Liveness and readiness

Suppose Redis goes down while the leaderboard API is running. Express can still answer an HTTP request, but a request that needs rankings may fail. The two health endpoints answer different questions about that situation.

- **Liveness** asks “Can Express respond?” `GET /health/live` returns `200 OK` with `{"status":"alive"}` as soon as the handler runs. It makes no calls to PostgreSQL or Redis.
- **Readiness** asks “Can this instance handle leaderboard traffic?” `GET /health/ready` checks PostgreSQL with `SELECT 1` and Redis with `PING`. Both must succeed within a shared two-second deadline for the endpoint to return `200 OK` with `{"status":"ready"}`. A failed check, a timeout, or shutdown in progress yields `503 Service Unavailable` with `{"status":"unavailable"}` if the server can still reply.

## What should you observe?

| Condition after startup | `GET /health/live` | `GET /health/ready` |
| --- | --- | --- |
| Express and both dependencies are responsive | 200 | 200 |
| PostgreSQL is unavailable | 200 | 503 |
| Redis is unavailable | 200 | 503 |
| Both dependencies are unavailable | 200 | 503 |
| The Express server has stopped | No HTTP response | No HTTP response |

A `503` means Express answered the probe and reported that the instance cannot serve traffic. If a dependency is already unavailable **at startup**, this backend waits for both connections before opening its HTTP port. During that time neither endpoint can answer.

## Try the checks locally

With the backend running on its default port, run these commands in PowerShell. The first line of each response shows the HTTP status.

```powershell
curl.exe -i http://localhost:8000/health/live
curl.exe -i http://localhost:8000/health/ready
```
