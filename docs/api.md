# API

The website and the phone app use this API, and so can your own tools. The full list of routes is in the
[API reference](api-reference.md). In development, interactive documentation is at `/api/v1/docs`.

## Basics

- All paths start with `/api/v1`. Requests and answers are JSON, except for file uploads and downloads.
- Times are ISO 8601 in UTC. Days are `YYYY-MM-DD` in the clinic's time zone. Money is a number in rupees.
- Signing in sets an HttpOnly cookie. Send it with every request.
- Requests that change something are refused when they come from a website that is not in `CORS_ORIGINS`.

## Signing in

```bash
curl -c cookies.txt -H 'Content-Type: application/json' -d '{"email": "you@example.com", "password": "…"}' http://127.0.0.1:8000/api/v1/auth/login
```

The answer is either the signed-in account, or a request for a code. In that case send the code from the email or the
authenticator app to `POST /auth/code` with the same cookies.

To look around without an account, open a demo role:

```bash
curl -c cookies.txt -H 'Content-Type: application/json' -d '{"role": "clinician"}' http://127.0.0.1:8000/api/v1/demo/session
```

```bash
curl -b cookies.txt http://127.0.0.1:8000/api/v1/today
```

## Errors

Every error has the same shape. `detail` can be shown to a person. `code` is for programs. `fields` names the inputs that
need attention.

```json
{
  "detail": "Say why there is a discount.",
  "code": "invalid",
  "fields": { "reason": "Needed for a discount." }
}
```

| Status | Meaning |
| --- | --- |
| 401 | Not signed in, or the session has ended |
| 403 | Signed in, but this role may not do it |
| 404 | It does not exist, or you may not know that it does |
| 409 | Someone else changed it first, or the step does not fit the current state. Reload and decide again |
| 413 | The request is too large |
| 422 | A value is missing or not possible |
| 429 | Too many attempts. The message says when to try again |

## Changes as they happen

`GET /events` keeps a connection open and sends a Server-Sent Event whenever something changes that the signed-in person
can see. The event says what changed, and the client loads that part again.
