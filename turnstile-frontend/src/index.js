// ─────────────────────────────────────────────────────────────────────────────
// Turnstile Frontend Worker — Login form with Cloudflare Turnstile widget
//
// Routing:
//   GET  /        → Serves the login form HTML
//   POST /login   → Validates Turnstile token + credentials via Auth Backend
//
// Bindings required (wrangler.toml):
//   env.AUTH_BACKEND      → Service Binding → cf-demo-auth Worker
//   env.TURNSTILE_SITE_KEY → [vars] public Turnstile site key
// ─────────────────────────────────────────────────────────────────────────────

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname, method } = { pathname: url.pathname, method: request.method };

    // ── Serve login form ──────────────────────────────────────────────────────
    if ((pathname === '/' || pathname === '') && method === 'GET') {
      const siteKey = env.TURNSTILE_SITE_KEY || '1x00000000000000000000AA';
      return htmlResponse(buildLoginHTML(siteKey), 200);
    }

    // ── Handle login form submission ──────────────────────────────────────────
    if (pathname === '/login' && method === 'POST') {
      return handleLogin(request, env);
    }

    return new Response('Not Found', { status: 404 });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Login handler — forwards to Auth Backend via Service Binding
// ─────────────────────────────────────────────────────────────────────────────
async function handleLogin(request, env) {
  if (!env.AUTH_BACKEND) {
    return htmlResponse(buildErrorHTML('Service binding AUTH_BACKEND is not configured.'), 503);
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return htmlResponse(buildErrorHTML('Invalid form submission.'), 400);
  }

  const turnstileToken = formData.get('cf-turnstile-response');
  const username       = (formData.get('username') || '').trim();
  const password       = formData.get('password') || '';

  if (!username || !password) {
    return htmlResponse(buildErrorHTML('Username and password are required.'), 400);
  }

  if (!turnstileToken) {
    return htmlResponse(buildErrorHTML('Turnstile challenge not completed. Please try again.'), 400);
  }

  // Forward to Auth Backend via Service Binding (never a public network call).
  const authRequest = new Request('http://internal/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      turnstileToken,
      username,
      password,
      ip: request.headers.get('CF-Connecting-IP') || '',
    }),
  });

  let authResult;
  try {
    const authResponse = await env.AUTH_BACKEND.fetch(authRequest);
    authResult = await authResponse.json();
  } catch (err) {
    return htmlResponse(buildErrorHTML('Auth service is temporarily unavailable.'), 502);
  }

  if (authResult.success) {
    return htmlResponse(buildSuccessHTML(authResult.username, authResult.email), 200);
  }

  // Map internal error codes to user-friendly messages.
  const msg = mapAuthError(authResult.error);
  return htmlResponse(buildErrorHTML(msg, true), 401);
}

function mapAuthError(error = '') {
  if (error.includes('Turnstile')) return 'Bot protection check failed. Please refresh and try again.';
  if (error.includes('credentials'))  return 'Incorrect username or password.';
  if (error.includes('Missing'))      return 'All fields are required.';
  return 'Login failed. Please try again.';
}

// ─────────────────────────────────────────────────────────────────────────────
// HTML builders
// ─────────────────────────────────────────────────────────────────────────────
function htmlResponse(body, status) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html;charset=UTF-8' },
  });
}

const SHARED_STYLES = /* css */ `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg:        #0b0b10;
    --surface:   #13131a;
    --surface-2: #1c1c26;
    --border:    #2a2a3a;
    --text:      #e4e4f0;
    --muted:     #8888a8;
    --orange:    #f48120;
    --red:       #ef4444;
    --green:     #22c55e;
    --radius:    14px;
    --font:      -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  }
  html, body {
    font-family: var(--font); background: var(--bg); color: var(--text);
    min-height: 100vh; display: flex; flex-direction: column;
    align-items: center; justify-content: center; padding: 1.5rem;
  }
  a { color: var(--orange); text-decoration: none; }
  a:hover { text-decoration: underline; }
`;

function buildLoginHTML(siteKey) {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Login · Cloudflare Turnstile Demo</title>
  <!-- Turnstile widget script — loads the challenge asynchronously -->
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
  <style>
    ${SHARED_STYLES}

    .card {
      width: 100%; max-width: 420px;
      background: var(--surface); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 2.25rem 2rem;
      box-shadow: 0 8px 40px rgba(0,0,0,.5);
    }
    .card-eyebrow {
      font-size: .7rem; font-weight: 700; text-transform: uppercase;
      letter-spacing: .1em; color: var(--orange);
      display: flex; align-items: center; gap: .4rem; margin-bottom: 1rem;
    }
    .card-eyebrow::before {
      content: ''; width: 6px; height: 6px; border-radius: 50%;
      background: var(--orange); display: inline-block;
    }
    .card-title { font-size: 1.6rem; font-weight: 800; margin-bottom: .35rem; }
    .card-sub   { font-size: .88rem; color: var(--muted); margin-bottom: 2rem; line-height: 1.6; }

    label { display: block; font-size: .8rem; font-weight: 600; color: var(--muted); margin-bottom: .45rem; }
    .field { margin-bottom: 1.1rem; }
    input[type="text"],
    input[type="password"] {
      width: 100%; padding: .7rem .9rem;
      background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 8px; color: var(--text); font-size: .95rem; font-family: var(--font);
      outline: none; transition: border-color .2s;
    }
    input:focus { border-color: var(--orange); }
    input::placeholder { color: var(--muted); opacity: .6; }

    /* Wrap the Turnstile widget so it fits the dark card */
    .turnstile-wrap {
      margin: 1.25rem 0;
      display: flex; justify-content: center;
      border-radius: 8px; overflow: hidden;
    }

    .btn-submit {
      width: 100%; padding: .8rem; margin-top: .5rem;
      background: var(--orange); color: #fff;
      border: none; border-radius: 8px; font-size: 1rem; font-weight: 700;
      cursor: pointer; transition: background .2s, opacity .2s;
      display: flex; align-items: center; justify-content: center; gap: .5rem;
    }
    .btn-submit:hover   { background: #d97118; }
    .btn-submit:disabled { opacity: .55; cursor: not-allowed; }

    .spinner {
      display: none; width: 18px; height: 18px; border-radius: 50%;
      border: 2px solid rgba(255,255,255,.3); border-top-color: #fff;
      animation: spin .7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .hint {
      font-size: .75rem; color: var(--muted); margin-top: 1.5rem; text-align: center; line-height: 1.6;
    }
    .back-link { display: block; text-align: center; margin-top: 1.25rem; font-size: .83rem; color: var(--muted); }
  </style>
</head>
<body>

  <div class="card">
    <div class="card-eyebrow">Turnstile Demo</div>
    <h1 class="card-title">Welcome back</h1>
    <p class="card-sub">Sign in to your account. The form is protected by Cloudflare Turnstile.</p>

    <form id="loginForm" method="POST" action="login">
      <div class="field">
        <label for="username">Username</label>
        <input type="text" id="username" name="username"
               placeholder="e.g. demo" autocomplete="username" required />
      </div>

      <div class="field">
        <label for="password">Password</label>
        <input type="password" id="password" name="password"
               placeholder="••••••••" autocomplete="current-password" required />
      </div>

      <!-- Cloudflare Turnstile widget renders here.
           The site key below is Cloudflare's public always-pass test key.
           Replace data-sitekey with your real site key in production. -->
      <div class="turnstile-wrap">
        <div class="cf-turnstile"
             data-sitekey="${siteKey}"
             data-theme="dark"
             data-callback="onTurnstileSuccess"
             data-expired-callback="onTurnstileExpire"
             data-error-callback="onTurnstileError">
        </div>
      </div>

      <button type="submit" class="btn-submit" id="submitBtn" disabled>
        <span class="spinner" id="spinner"></span>
        <span id="btnLabel">Complete the challenge first</span>
      </button>
    </form>

    <p class="hint">
      Demo credentials: <strong>demo / password123</strong> &nbsp;|&nbsp; <strong>admin / admin123</strong>
    </p>
    <a class="back-link" href="/">← Back to Demo Hub</a>
  </div>

  <script>
    const form      = document.getElementById('loginForm');
    const btn       = document.getElementById('submitBtn');
    const spinner   = document.getElementById('spinner');
    const btnLabel  = document.getElementById('btnLabel');

    function onTurnstileSuccess(token) {
      btn.disabled = false;
      btnLabel.textContent = 'Sign In';
    }

    function onTurnstileExpire() {
      btn.disabled = true;
      btnLabel.textContent = 'Challenge expired — refresh';
    }

    function onTurnstileError() {
      btn.disabled = true;
      btnLabel.textContent = 'Challenge error — refresh page';
    }

    form.addEventListener('submit', () => {
      btn.disabled = true;
      spinner.style.display = 'block';
      btnLabel.textContent = 'Signing in…';
    });
  </script>

</body>
</html>`;
}

function buildSuccessHTML(username, email) {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Login Successful · Cloudflare Turnstile Demo</title>
  <style>
    ${SHARED_STYLES}
    .card {
      width: 100%; max-width: 420px; text-align: center;
      background: var(--surface); border: 1px solid rgba(34,197,94,.3);
      border-radius: var(--radius); padding: 2.5rem 2rem;
      box-shadow: 0 8px 40px rgba(0,0,0,.5);
    }
    .icon { font-size: 3rem; margin-bottom: 1rem; }
    h1 { font-size: 1.6rem; font-weight: 800; color: var(--green); margin-bottom: .5rem; }
    .sub { color: var(--muted); font-size: .9rem; line-height: 1.7; margin-bottom: 1.75rem; }
    .user-chip {
      display: inline-flex; align-items: center; gap: .5rem;
      background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 99px; padding: .4rem 1rem; font-size: .85rem;
      margin-bottom: 1.75rem;
    }
    .user-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); }
    .btn-back {
      display: inline-block; padding: .7rem 1.75rem;
      background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 8px; color: var(--text); font-weight: 600; font-size: .9rem;
      cursor: pointer; text-decoration: none; transition: border-color .2s;
    }
    .btn-back:hover { border-color: var(--orange); color: var(--orange); text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>Login Successful</h1>
    <p class="sub">
      Turnstile verification passed and your credentials were validated against the D1 database.
    </p>
    <div class="user-chip">
      <span class="user-dot"></span>
      <strong>${escapeHTML(username)}</strong>
      ${email ? `<span style="color:var(--muted)">· ${escapeHTML(email)}</span>` : ''}
    </div>
    <br />
    <a class="btn-back" href="/">← Back to Demo Hub</a>
  </div>
</body>
</html>`;
}

function buildErrorHTML(message, showRetry = false) {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Login Failed · Cloudflare Turnstile Demo</title>
  <style>
    ${SHARED_STYLES}
    .card {
      width: 100%; max-width: 420px; text-align: center;
      background: var(--surface); border: 1px solid rgba(239,68,68,.3);
      border-radius: var(--radius); padding: 2.5rem 2rem;
      box-shadow: 0 8px 40px rgba(0,0,0,.5);
    }
    .icon { font-size: 3rem; margin-bottom: 1rem; }
    h1 { font-size: 1.5rem; font-weight: 800; color: var(--red); margin-bottom: .5rem; }
    .sub { color: var(--muted); font-size: .88rem; line-height: 1.7; margin-bottom: 1.75rem; }
    .error-msg {
      background: rgba(239,68,68,.08); border: 1px solid rgba(239,68,68,.25);
      border-radius: 8px; padding: .75rem 1rem; font-size: .85rem;
      color: #fca5a5; margin-bottom: 1.75rem; text-align: left;
    }
    .actions { display: flex; gap: .75rem; justify-content: center; flex-wrap: wrap; }
    .btn {
      display: inline-block; padding: .65rem 1.5rem;
      border-radius: 8px; font-weight: 600; font-size: .88rem; cursor: pointer;
      text-decoration: none; transition: border-color .2s, background .2s;
    }
    .btn-primary { background: var(--orange); color: #fff; border: 1px solid transparent; }
    .btn-primary:hover { background: #d97118; text-decoration: none; }
    .btn-ghost { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
    .btn-ghost:hover { border-color: var(--orange); color: var(--orange); text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">❌</div>
    <h1>Login Failed</h1>
    <p class="sub">We couldn&apos;t sign you in. Please review the error below.</p>
    <div class="error-msg">${escapeHTML(message)}</div>
    <div class="actions">
      ${showRetry ? '<a class="btn btn-primary" href="">Try Again</a>' : ''}
      <a class="btn btn-ghost" href="/">← Back to Hub</a>
    </div>
  </div>
</body>
</html>`;
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
