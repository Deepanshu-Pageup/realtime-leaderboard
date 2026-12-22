# Real-time Leaderboard --- Development Roadmap

## 1. Project objective

Build a real-time, multi-game leaderboard as a practical backend and system design learning project. Users register, authenticate, submit scores, view global and game-specific rankings, check personal rank, and retrieve period-specific top-player reports.

## 2. Technology and architecture

-   Backend: Node.js, Express 5, TypeScript (strict, NodeNext ESM), npm.
-   Database: PostgreSQL, Prisma 7, PostgreSQL driver adapter.
-   Ranking: Redis Sorted Sets, node-redis v5.
-   Frontend: React, Vite, TypeScript.
-   Real-time delivery: Socket.IO.
-   Validation and security: Zod, JWT, bcrypt, rate limiting.
-   Quality: Vitest, Supertest, OpenAPI/Swagger; Docker and CI later.

PostgreSQL is the authoritative score history. Redis is a rebuildable ranking projection. Socket.IO notifies clients after ranking updates. Keep modules loosely coupled and infrastructure clients shared per process. Implement tasks manually, using AI for explanations, review and debugging rather than complete implementations.

## 3. Progress

-   Phase 0: Complete.
-   Phase 1: 5 of 8 tasks confirmed complete (62.5%).
-   Current task: LB-106 --- Redis integration. Completion not yet confirmed.
-   Next: LB-107 --- Health and readiness endpoints.

## Phase 0 --- Environment and repository

-   [x] Verify Node.js, npm, Git, PostgreSQL and WSL Redis.
-   [x] Initialize repository, backend, frontend and docs directories.
-   [x] Establish Git ignore rules and development conventions.

## Phase 1 --- Backend foundation

-   [x] **LB-101** --- Initialize Node.js and TypeScript; dev, build, start and typecheck scripts.
-   [x] **LB-102** --- Separate Express app, HTTP server and versioned API router.
-   [x] **LB-103** --- Centralized dotenv/Zod configuration, safe defaults and fail-fast validation.
-   [x] **LB-104** --- AppError, centralized error middleware, JSON 404, malformed JSON and async error handling.
-   [x] **LB-105** --- PostgreSQL/Prisma setup, shared client, pool, connectivity verification, bootstrap and graceful shutdown.
-   [ ] **LB-106** --- Redis integration: validated REDIS_URL, shared client, PING, bounded startup retries, runtime reconnection, offline queue policy, shutdown cleanup and Sorted Set CLI exercises.
-   [ ] **LB-107** --- Liveness and readiness endpoints; bounded PostgreSQL/Redis probes, safe responses, HTTP 503 when not ready, shutdown readiness state.
-   [ ] **LB-108** --- Structured logging, request IDs, secret redaction, Vitest/Supertest foundation tests and quality scripts.

Exit gate: Both dependencies initialize and close reliably; health endpoints, error handling, typecheck, build and foundation tests pass.

## Phase 2 --- Database design

-   [ ] **LB-201** --- Define entities: User, Game, ScoreSubmission; decide score limits, common points scale and UTC period boundaries.
-   [ ] **LB-202** --- Implement Prisma models, relations, unique constraints and indexes; unique submission identifier for idempotency.
-   [ ] **LB-203** --- Configure development shadow database permissions and create initial migration; verify migration from a clean database.
-   [ ] **LB-204** --- Create development seed data and document schema and query patterns.

Exit gate: Reproducible migrations, valid relations, duplicate prevention and documented schema.

## Phase 3 --- Authentication and users

-   [ ] **LB-301** --- Registration with Zod validation, unique email and password hashing.
-   [ ] **LB-302** --- Login and short-lived JWT access tokens; define refresh-token rotation and revocation policy.
-   [ ] **LB-303** --- Authentication middleware, current-user endpoint and logout/refresh flow.
-   [ ] **LB-304** --- Auth rate limits, safe errors and integration tests.

Exit gate: Protected endpoints reject unauthorized requests; passwords and tokens are not exposed in logs or responses.

## Phase 4 --- Games and score submissions

-   [ ] **LB-401** --- Game management and active-game listing; restrict administrative operations.
-   [ ] **LB-402** --- Authenticated score submission API; validate game, points and submission identifier.
-   [ ] **LB-403** --- Persist submissions transactionally; handle duplicate and concurrent requests safely.
-   [ ] **LB-404** --- Score history and pagination; tests for invalid, duplicate and concurrent submissions.

Exit gate: Accepted submissions are durable, attributable and idempotent. Define trusted score sources before public deployment; client-submitted scores alone are not cheat-proof.

## Phase 5 --- Redis leaderboard engine

-   [ ] **LB-501** --- Key factory and ranking policy: global, game, daily, weekly and monthly keys; user IDs as members; document tie-breaking and retention.
-   [ ] **LB-502** --- Project committed score submissions into Redis; use atomic Redis operations where appropriate.
-   [ ] **LB-503** --- Global and game leaderboard APIs with bounded pagination and profile enrichment from PostgreSQL.
-   [ ] **LB-504** --- Personal rank and score endpoints; convert zero-based ranks and handle unranked users.
-   [ ] **LB-505** --- Reliable projection delivery: transactional outbox, retries and idempotent application of events; avoid duplicate ZINCRBY on retries.
-   [ ] **LB-506** --- Rebuild and reconciliation from PostgreSQL; coordinate concurrent updates during rebuild and test Redis data loss.
-   [ ] **LB-507** --- Ranking correctness, concurrency and failure-recovery tests.

Exit gate: Rankings match committed score history after retries, outages and rebuilds. Projection lag is documented and observable.

## Phase 6 --- Reports and period rankings

-   [ ] **LB-601** --- Daily, weekly and monthly rankings using agreed UTC boundaries and retention rules.
-   [ ] **LB-602** --- Top-player report API with game and period filters.
-   [ ] **LB-603** --- Custom date-range reports from PostgreSQL; indexes, pagination and query-plan review.
-   [ ] **LB-604** --- Verify period boundaries, ties, empty reports and historical accuracy.

Exit gate: Period and custom-range results agree with authoritative submissions.

## Phase 7 --- Real-time communication

-   [ ] **LB-701** --- Attach Socket.IO to existing HTTP server; authenticate connections and restrict origins.
-   [ ] **LB-702** --- Global/game rooms, subscribe/unsubscribe and connection lifecycle.
-   [ ] **LB-703** --- Publish ranking updates only after projection succeeds; define event payloads and versioning.
-   [ ] **LB-704** --- Client reconnection, snapshot refresh and missed-event recovery; graceful socket shutdown.
-   [ ] **LB-705** --- Multi-instance Socket.IO adapter and load tests when horizontal scaling is needed.

Exit gate: Connected clients see updates and recover correct state after disconnection.

## Phase 8 --- Frontend

-   [ ] **LB-801** --- React/Vite/TypeScript setup; feature-based modules, routing and shared API client.
-   [ ] **LB-802** --- Registration/login and protected routes.
-   [ ] **LB-803** --- Global/game leaderboard, pagination, filters and personal rank.
-   [ ] **LB-804** --- Score submission and history UI.
-   [ ] **LB-805** --- Reports and period filters.
-   [ ] **LB-806** --- Socket.IO integration, reconnect status and smooth ranking updates.
-   [ ] **LB-807** --- Responsive UI, accessibility, loading/empty/error states and end-to-end tests.

Exit gate: Complete user journeys work against the actual backend without mock data.

## Phase 9 --- Production hardening and deployment

-   [ ] **LB-901** --- Security review: CORS, security headers, request limits, authorization, secrets and TLS.
-   [ ] **LB-902** --- OpenAPI documentation and API contract verification.
-   [ ] **LB-903** --- Load testing; measure latency, throughput, pool usage, Redis memory and projection lag.
-   [ ] **LB-904** --- Dockerize services and define local orchestration; production environment configuration.
-   [ ] **LB-905** --- CI pipeline: install, generate Prisma client, typecheck, lint, tests and build.
-   [ ] **LB-906** --- Deployment, migration workflow, monitoring, backup/restore and rollback procedures.
-   [ ] **LB-907** --- Final end-to-end verification, operational runbook and portfolio README.

Exit gate: Repeatable deployment, monitored dependencies, tested recovery and documented performance limits.

## 4. Definition of done for every task

-   [ ] Understand the underlying concept and design trade-offs.
-   [ ] Implement the task manually with clear module boundaries.
-   [ ] Verify happy paths, relevant failure paths and security constraints.
-   [ ] Run typecheck, build and applicable tests.
-   [ ] Update documentation, remove temporary test routes and avoid committing secrets or generated artifacts.
-   [ ] Commit with a descriptive message and update this roadmap.

## 5. Design decisions and open questions

-   Cumulative points across games are the proposed ranking model; confirm normalization and score limits before implementation.
-   UTC periods and deterministic Redis tie ordering are proposed; shared competition ranks are not assumed.
-   Redis updates are eventually consistent with PostgreSQL; transactional outbox and idempotent projection are planned, not implemented.
-   Docker and multi-instance deployment are deferred until the core system works.
-   No unnecessary AI skills or agent configuration files are required.
-   Phase 2 onward task IDs and scope are proposed planning decisions and may be refined as requirements become clearer.
-   Completion status is based on the conversation, not a repository inspection.
