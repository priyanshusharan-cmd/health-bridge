# Development

## What you need

- Python 3.13 or newer
- Node.js 24
- MongoDB 8 and Redis 7, installed or in Docker
- Tesseract, only for reading photos and scans (`brew install tesseract` or `apt install tesseract-ocr`)

## Start it

**1. The databases.** MongoDB must run as a replica set, because the API uses transactions. One member is enough.

```bash
docker run -d --name hb-mongo -p 127.0.0.1:27017:27017 mongo:8 --replSet rs0 --bind_ip_all
```

```bash
docker exec hb-mongo mongosh --quiet --eval "rs.initiate({_id: 'rs0', members: [{_id: 0, host: '127.0.0.1:27017'}]})"
```

```bash
docker run -d --name hb-redis -p 127.0.0.1:6379:6379 redis:7-alpine
```

**2. The API.**

```bash
python3 -m venv .venv
```

```bash
.venv/bin/pip install -r backend/requirements.lock.txt -r backend/requirements-dev.txt
```

```bash
cp .env.example .env
```

```bash
.venv/bin/uvicorn app.main:app --app-dir backend --reload --reload-dir backend/app
```

The demo clinic is built on the first start. API documentation is at <http://127.0.0.1:8000/api/v1/docs>.

**3. The website**, in a second terminal. It opens at <http://localhost:5173>.

```bash
npm ci --prefix frontend
```

```bash
npm run dev --prefix frontend
```

The phone app is described in [mobile.md](mobile.md).

## Codes without an email provider

In development, emails are printed in the API's log. Look there for the 6-digit code after signing up.

## Rebuild the demo

The demo clinic is rebuilt when it is first opened on a new day. To rebuild it now:

```bash
cd backend && ../.venv/bin/python -m app.demo
```

It only replaces the demo clinic's own data, in the database your `.env` points to.

## Checks

These run on every pull request. Run the ones for the part you changed.

| Part | Command |
| --- | --- |
| API style | `.venv/bin/ruff check backend && .venv/bin/ruff format --check backend` |
| API tests | `.venv/bin/python -m pytest backend/tests` |
| Website | `npm run format:check`, `typecheck`, `lint`, `test` and `build`, each with `--prefix frontend` |
| Phone app | `npm run format:check`, `typecheck`, `lint`, `test` and `bundle`, each with `--prefix mobile` |

API tests use the local MongoDB and create a database that is dropped afterwards. They refuse to run against Atlas.
Redis is replaced by an in-memory copy.

## How the code is written

- **Routes stay thin.** A route checks input and access and calls a service. Rules live in `services`.
- **One rule, one place.** Limits are in `core/ratelimit.py`, permissions in `core/permissions.py`, settings in
  `core/config.py`, and colours, sizes and patterns in `frontend/src/styles`.
- **Guard changes with the database.** Use a conditional update or a unique index when two people could act at once. Do not
  read, decide and then write.
- **Tell the person what to do next.** Every error has a plain sentence, and field errors name the field.
- **Test what can go wrong.** New routes need a test with a role that must be refused.
- **Words.** Sentence case, everyday words, no jargon. The website and app share them where they mean the same thing.

## The design

[DESIGN.md](../DESIGN.md) describes the visual system. In short: paper and ink, one display face for headings, square
corners, and fill patterns for state. Red is kept for conflicts and errors.
