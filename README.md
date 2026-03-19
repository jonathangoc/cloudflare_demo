# Cloudflare Demo Hub

A modular, microservices-based demo platform built entirely on the Cloudflare Developer Platform.

---

## Architecture Overview

```
Browser (Public Internet)
    │
    ▼  HTTPS
┌─────────────────────────────────┐
│  Hub Worker  (cf-demo-hub)      │  ← Only publicly exposed Worker
│  Landing page + request router  │
└────────────┬────────────────────┘
             │ Service Binding (zero-latency, private)
             ▼
┌─────────────────────────────────────────┐
│  Turnstile Frontend  (cf-demo-turnstile) │  ← No public route
│  Login form HTML + form POST handler     │
└────────────┬────────────────────────────┘
             │ Service Binding (zero-latency, private)
             ▼
┌─────────────────────────────────────────┐
│  Auth Backend  (cf-demo-auth)            │  ← No public route
│  Turnstile siteverify + D1 credential   │
│  check + last_login update              │
└────────────┬────────────────────────────┘
             │ D1 Binding
             ▼
┌──────────────────────┐
│  D1 Database         │
│  (cf-demo-users)     │
└──────────────────────┘
```

### Why Service Bindings?

- **Zero overhead** — both Workers run on the same Cloudflare server thread; no extra latency.
- **Isolated from the internet** — `cf-demo-turnstile` and `cf-demo-auth` are unreachable via any public URL; they only accept calls through their declared Service Bindings.
- **Independent deployability** — each Worker can be updated and deployed separately.

---

## Request Flow

### 1. Landing Page

```
GET https://your-hub.workers.dev/
→ Hub Worker returns dashboard HTML (inline, no sub-Worker call)
```

### 2. Turnstile Demo Page

```
GET https://your-hub.workers.dev/demo/turnstile
→ Hub strips /demo/turnstile prefix
→ Hub calls env.TURNSTILE_DEMO.fetch("http://internal/")   [Service Binding]
→ Turnstile Frontend returns login form HTML
→ Hub injects <base href="/demo/turnstile/"> and returns to browser
```

### 3. Login Submission

```
POST https://your-hub.workers.dev/demo/turnstile/login
  body: { username, password, cf-turnstile-response }
→ Hub strips prefix → Turnstile Frontend receives POST /login
→ Turnstile Frontend calls env.AUTH_BACKEND.fetch("http://internal/validate")  [Service Binding]
  body: { turnstileToken, username, password, ip }
→ Auth Backend:
    (a) POST https://challenges.cloudflare.com/turnstile/v0/siteverify  [external fetch]
    (b) SELECT … FROM users WHERE username = ? AND password_hash = ?    [D1 query]
    (c) UPDATE users SET last_login = datetime('now') WHERE id = ?      [D1 write]
→ Auth Backend returns JSON { success, username, email }
→ Turnstile Frontend returns success or error HTML page
→ Hub passes through to browser
```

---

## Project Structure

```
cloudflare_demo/
├── hub/                        # Service 1 — Public entry point
│   ├── wrangler.toml
│   └── src/index.js
│
├── turnstile-frontend/         # Service 2 — Login form (private)
│   ├── wrangler.toml
│   └── src/index.js
│
├── auth-backend/               # Service 3 — Auth logic (private)
│   ├── wrangler.toml
│   └── src/index.js
│
├── schema.sql                  # D1 schema + seed data
└── README.md
```

---

## Environment Variables & Secrets

| Worker | Name | Kind | Description |
|---|---|---|---|
| `cf-demo-turnstile` | `TURNSTILE_SITE_KEY` | `[vars]` (public) | Turnstile **site key** — embedded in HTML served to browsers. Safe to commit. |
| `cf-demo-auth` | `TURNSTILE_SECRET_KEY` | Secret | Turnstile **secret key** — used for server-side siteverify. **Never** commit to source. |
| `cf-demo-auth` | `DB` | D1 Binding | D1 database binding, configured in `wrangler.toml`. |

### Set the secret

```bash
cd auth-backend
npx wrangler secret put TURNSTILE_SECRET_KEY
# paste your secret key when prompted
```

### Cloudflare Test Keys (local development only)

| Key | Value | Behaviour |
|---|---|---|
| Site key | `1x00000000000000000000AA` | Always passes |
| Site key | `2x00000000000000000000AB` | Always blocks |
| Secret key | `1x0000000000000000000000000000000AA` | Always passes siteverify |

---

## Deployment Guide

### Prerequisites

- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) `>= 3`
- A Cloudflare account with Workers and D1 enabled
- Turnstile site + secret keys from the [Cloudflare Dashboard](https://dash.cloudflare.com/?to=/:account/turnstile)

### Step 1 — Create the D1 database

```bash
npx wrangler d1 create cf-demo-users
```

Copy the `database_id` from the output and paste it into `auth-backend/wrangler.toml`:

```toml
[[d1_databases]]
binding      = "DB"
database_name = "cf-demo-users"
database_id  = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"   # ← paste here
```

### Step 2 — Apply the schema and seed data

```bash
# Remote (production)
npx wrangler d1 execute cf-demo-users --file=schema.sql

# Local development
npx wrangler d1 execute cf-demo-users --local --file=schema.sql
```

### Step 3 — Set the Turnstile secret key

```bash
cd auth-backend
npx wrangler secret put TURNSTILE_SECRET_KEY
```

### Step 4 — Update the Turnstile site key (production)

In `turnstile-frontend/wrangler.toml`, replace the test key:

```toml
[vars]
TURNSTILE_SITE_KEY = "0x4AAAAAAA..."   # your real site key
```

### Step 5 — Deploy all three Workers (order matters)

```bash
# Deploy backend first (no dependencies)
cd auth-backend && npx wrangler deploy && cd ..

# Deploy turnstile frontend (depends on auth-backend existing)
cd turnstile-frontend && npx wrangler deploy && cd ..

# Deploy hub last (depends on turnstile-frontend existing)
cd hub && npx wrangler deploy && cd ..
```

### Step 6 — Local development (all three workers)

Wrangler supports running multiple Workers locally with Service Bindings:

```bash
# Terminal 1
cd auth-backend && npx wrangler dev --port 8792

# Terminal 2
cd turnstile-frontend && npx wrangler dev --port 8791

# Terminal 3
cd hub && npx wrangler dev --port 8790
```

> **Note:** For local Service Bindings to resolve, Wrangler uses `wrangler dev --service` flags or the experimental `--multi-worker` mode. Alternatively, use `wrangler dev` in each directory — Wrangler 3 auto-discovers running local Workers.

---

## Demo Credentials

| Username | Password | SHA-256 hash stored in D1 |
|---|---|---|
| `demo` | `password123` | `ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f` |
| `admin` | `admin123` | `240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9` |

> **Security note:** SHA-256 is used in this demo for portability within the Workers runtime. In production, use a proper password KDF (bcrypt, Argon2) via a WASM port or a Durable Object with Node.js compatibility mode enabled.

---

## Security Practices Implemented

| Practice | Where |
|---|---|
| Secret keys stored as Wrangler secrets (not in source) | `auth-backend` |
| Secure response headers (`X-Content-Type-Options`, `X-Frame-Options`, `HSTS`, etc.) | Hub Worker |
| Content Security Policy allowing only Turnstile's challenge iframe domain | Hub Worker |
| Input length validation before DB queries | Auth Backend |
| Identical HTTP status for both bad Turnstile and bad credentials (prevents enumeration) | Auth Backend |
| Auth Backend has no public route — only reachable via Service Binding | `auth-backend/wrangler.toml` |
| HTML output is escaped before rendering in responses | Turnstile Frontend |
| Parameterised D1 queries (no string interpolation) | Auth Backend |
