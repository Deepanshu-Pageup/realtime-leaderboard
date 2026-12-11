# Study notes · Error handling in Express 5

## Which errors reach the middleware?

**Follow the promise the handler returns.** If that promise rejects, Express 5 forwards the error to the error-handling middleware.

| Inside a route handler | What happens if the operation fails? |
| --- | --- |
| `await someDatabaseOperation()` inside an `async` handler | An uncaught rejection rejects the handler’s promise. Express forwards the error. |
| `return someDatabaseOperation()` | Express receives the promise directly and forwards its rejection. |
| `someDatabaseOperation()` without `await`, `return`, or a rejection handler | The promise is detached. Its rejection needs separate handling. |
| A `setTimeout` callback that throws | The callback runs separately. To send the error to Express, catch it inside the callback and call `next(error)`. |

## When should I use `try/catch`?

Skip a controller-level `catch` whose only job is calling `next(error)` for an awaited operation. Add one when the controller needs to **act on the failure**.

- **Recover** by returning a fallback value.
- **Translate** a database or infrastructure error into an application error.
- **Retry** an operation when it is safe to repeat.
- **Clean up** resources after a failure. Use `finally` when cleanup must run on success too.

> **Quick check:** If you remove `await` from a database call, will Express still catch its rejection? Yes, if you return its promise. If you start the call and return nothing, you must handle the rejection separately.

## Implementation walkthrough

### 1. Define the successful API response

In [api-response.ts](../backend/src/lib/api-response.ts), define `ApiResponse<T>` with three fields. `success` is a boolean, `message` is a string, and `data` has type `T`. Each route chooses its own `T`. For the welcome endpoint, `T` is `{ version: string }`.

### 2. Send the response from the route

In [routes/index.ts](../backend/src/routes/index.ts), read the configured API version and register the versioned route. `satisfies` checks the object at compile time. `res.json()` sends it to the client with the default HTTP status of 200.

```ts
router.get(`/api/${apiVersion}`, (_req, res) => {
  res.json({
    success: true,
    message: welcomeMessage,
    data: { version: apiVersion },
  } satisfies ApiResponse<{ version: string }>);
});
```

### 3. Describe a known failure with `ApiError`

In [app-error.ts](../backend/src/shared/errors/app-error.ts), extend `Error` and call `super(message)`. Store the HTTP status, a string code clients can check, and optional details. The middleware uses `instanceof ApiError` to recognize these failures. For example, `new ApiError("Leaderboard not found", 404, "LEADERBOARD_NOT_FOUND")` carries everything needed to build a response. A route can throw the instance or pass it to `next(error)`.

### 4. Implement the not-found middleware

Express treats an unmatched route as normal fallthrough. Put [not-found.middleware.ts](../backend/src/middlewares/not-found.middleware.ts) after the router to turn that fallthrough into a 404. Build an `ApiError` with the request method and original URL in its message, then pass it to the error handler.

```ts
const error = new ApiError(
  `Route ${req.method} ${req.originalUrl} not found`,
  404,
  "ROUTE_NOT_FOUND",
  { method: req.method, path: req.path },
);
next(error);
```

### 5. Implement the error-handling middleware

Declare all four parameters in [error.middleware.ts](../backend/src/middlewares/error.middleware.ts): `(error, req, res, next)`. Express uses the four-argument signature to identify an error handler. Give `error` the type `unknown` and check what it contains before reading its fields.

| Check in the current handler | Action |
| --- | --- |
| The response headers were already sent | A second response cannot be written. In production, log a generic message and close the connection. In other environments, forward the error to Express. |
| The JSON parser raised a `SyntaxError` with type `entity.parse.failed` | Send 400 with `INVALID_JSON`, the parser message, and the submitted text in `details.value` when available. |
| Another error carries a numeric 4xx status, such as 413 | For a non-`ApiError`, call `next(error)`. Express's default handler writes the response, so its format can differ from the application's JSON. |
| An unexpected value reaches the handler | Send 500 with `INTERNAL_SERVER_ERROR` and a generic message. Production logs a short message. Other environments also log the original value. |
| The error is an `ApiError` | Use `error.statusCode` as the HTTP status and send `success: false`, `code`, `message`, and optional `details`. |

**Type detail.** The `ApiErrorResponse` interface in this repo declares a nested `error` object with a numeric code. The middleware currently sends a top-level string `code`. The separate `ValidationErrorResponse` interface describes field-level validation errors, but the middleware has no branch that produces that shape. TypeScript interfaces alone do not change what clients receive.

### 6. Register the handlers in request order

In [app.ts](../backend/src/app.ts), mount the body parsers first so routes can read the parsed body. Mount the router next, the 404 handler after the router, and the error handler last.

```ts
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/", router);
app.use(notFoundMiddleware);
app.use(errorMiddleWare);
```

### 7. Trace a few requests

| Request | Expected result |
| --- | --- |
| `GET /api/v1` with the default API version | 200 JSON with `success: true`, the welcome message, and `data.version` set to `"v1"`. |
| `GET /missing` | The router falls through. The 404 middleware creates an `ApiError`, and the error middleware sends the JSON below. |
| `POST /missing` with `Content-Type: application/json` and body `{"score":}` | 400 with `INVALID_JSON`. Parsing fails before routing, so the request skips the 404 handler. |

**Example response for `GET /missing`**

```json
{
  "success": false,
  "code": "ROUTE_NOT_FOUND",
  "message": "Route GET /missing not found",
  "details": { "method": "GET", "path": "/missing" }
}
```
