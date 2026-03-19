// ─────────────────────────────────────────────────────────────────────────────
// Auth Backend Worker — Private service (no public route)
//
// This Worker is ONLY reachable via the Service Binding declared in the
// Turnstile Frontend's wrangler.toml. It has no workers.dev subdomain exposed
// and should never be bound to a public route.
//
// Routing:
//   POST /validate  → Validates Turnstile token + checks D1 credentials
//   *               → 404
//
// Bindings required (wrangler.toml):
//   env.DB                  → D1 Binding     → cf-demo-users database
//   env.TURNSTILE_SECRET_KEY → Secret (wrangler secret put TURNSTILE_SECRET_KEY)
// ─────────────────────────────────────────────────────────────────────────────

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/validate' && request.method === 'POST') {
      return handleValidate(request, env);
    }

    return jsonResponse({ success: false, error: 'Not Found' }, 404);
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// /validate — Full validation pipeline
// ─────────────────────────────────────────────────────────────────────────────
async function handleValidate(request, env) {
  // ── Parse body ─────────────────────────────────────────────────────────────
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const { turnstileToken, username, password, ip } = body;

  if (!turnstileToken || !username || !password) {
    return jsonResponse({ success: false, error: 'Missing required fields: turnstileToken, username, password' }, 400);
  }

  // Guard: reject suspiciously long inputs to prevent injection surface area.
  if (username.length > 64 || password.length > 128 || turnstileToken.length > 2048) {
    return jsonResponse({ success: false, error: 'Input exceeds maximum length' }, 400);
  }

  // ── Step 1: Validate Turnstile token via Cloudflare siteverify ────────────
  const tsResult = await verifyTurnstile(turnstileToken, ip, env.TURNSTILE_SECRET_KEY);
  if (!tsResult.success) {
    return jsonResponse(
      {
        success: false,
        error: 'Turnstile verification failed',
        codes: tsResult['error-codes'] ?? [],
      },
      401,
    );
  }

  // ── Step 2: Hash the submitted password ───────────────────────────────────
  // Using SHA-256 for this demo. Production systems should use a proper KDF.
  let hash;
  try {
    hash = await sha256(password);
  } catch {
    return jsonResponse({ success: false, error: 'Internal hashing error' }, 500);
  }

  // ── Step 3: Look up credentials in D1 ─────────────────────────────────────
  let user;
  try {
    user = await env.DB
      .prepare('SELECT id, username, email FROM users WHERE username = ? AND password_hash = ? LIMIT 1')
      .bind(username, hash)
      .first();
  } catch (err) {
    // Do not leak DB error details to the caller.
    console.error('D1 query error:', err);
    return jsonResponse({ success: false, error: 'Database error' }, 500);
  }

  if (!user) {
    // Return the same status code as Turnstile failure to avoid leaking which
    // step failed (prevents username enumeration via status codes).
    return jsonResponse({ success: false, error: 'Invalid credentials' }, 401);
  }

  // ── Step 4: Update last_login timestamp ────────────────────────────────────
  try {
    await env.DB
      .prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?")
      .bind(user.id)
      .run();
  } catch (err) {
    // Non-fatal: log but continue — the user is authenticated.
    console.error('Failed to update last_login:', err);
  }

  return jsonResponse({ success: true, username: user.username, email: user.email ?? null });
}

// ─────────────────────────────────────────────────────────────────────────────
// Turnstile server-side verification
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
// ─────────────────────────────────────────────────────────────────────────────
async function verifyTurnstile(token, ip, secretKey) {
  if (!secretKey) {
    console.error('TURNSTILE_SECRET_KEY secret is not set.');
    return { success: false, 'error-codes': ['missing-secret-key'] };
  }

  const body = new URLSearchParams();
  body.set('secret',   secretKey);
  body.set('response', token);
  if (ip) body.set('remoteip', ip);

  const resp = await fetch(TURNSTILE_VERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!resp.ok) {
    return { success: false, 'error-codes': ['siteverify-http-error'] };
  }

  return resp.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns the SHA-256 hex digest of a UTF-8 string using the Web Crypto API
 * (available natively in all Cloudflare Workers runtimes).
 */
async function sha256(message) {
  const data       = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
