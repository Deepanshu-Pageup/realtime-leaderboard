# Redis graceful shutdown

Run these commands from `backend/` with the backend dependencies installed, Prisma Client generated, and local development PostgreSQL and Redis running. The test starts the real HTTP server using the backend's environment configuration, so its configured port must be free.

```sh
npm run test:redis:shutdown
```

The script runs both cases in sequence. To run a single case, use `npm run test:redis:shutdown:sigint` or `npm run test:redis:shutdown:sigterm`.

Each run starts a fresh backend, checks that Redis answers `PING`, then requests shutdown while a one-second `BLPOP` is pending on a unique empty list. A passing run prints `PASS` with the signal name and exits with code 0. If shutdown drops the pending reply, leaves the connection open, or reaches the backend's ten-second deadline, the test fails.

On Linux and macOS the test sends the process an OS signal. On Windows it emits the corresponding Node process event to exercise the same application handler.
