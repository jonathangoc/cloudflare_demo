// ─────────────────────────────────────────────────────────────────────────────
// Hub Worker — Entry point for the Cloudflare Demo Platform
//
// Routing:
//   GET  /                     → Serves the dark-themed dashboard landing page
//   GET  /demo/turnstile/*     → Proxies to cf-demo-turnstile via Service Binding
//   POST /demo/turnstile/*     → Proxies to cf-demo-turnstile via Service Binding
//
// Bindings required (wrangler.toml):
//   env.TURNSTILE_DEMO  → Service Binding → cf-demo-turnstile Worker
// ─────────────────────────────────────────────────────────────────────────────

const SECURE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
};

const HUB_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: https://cloudflare.com; " +
  "connect-src 'self'";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // ── Landing page ──────────────────────────────────────────────────────────
    if (pathname === '/' || pathname === '') {
      return new Response(buildHubHTML(), {
        headers: {
          'Content-Type': 'text/html;charset=UTF-8',
          'Content-Security-Policy': HUB_CSP,
          ...SECURE_HEADERS,
        },
      });
    }

    // ── Proxy to Turnstile Frontend via Service Binding ───────────────────────
    const TURNSTILE_PREFIX = '/demo/turnstile';
    if (pathname.startsWith(TURNSTILE_PREFIX)) {
      if (!env.TURNSTILE_DEMO) {
        return new Response('Service binding TURNSTILE_DEMO is not configured.', {
          status: 503,
          headers: SECURE_HEADERS,
        });
      }

      // Strip the mount prefix so the sub-Worker sees clean paths.
      // /demo/turnstile        → /
      // /demo/turnstile/login  → /login
      const subPath = pathname.slice(TURNSTILE_PREFIX.length) || '/';
      const internalUrl = new URL(subPath, 'http://internal');
      internalUrl.search = url.search;

      const proxiedRequest = new Request(internalUrl.toString(), {
        method: request.method,
        headers: request.headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      });

      const subResponse = await env.TURNSTILE_DEMO.fetch(proxiedRequest);

      // For HTML responses inject a <base> tag so relative URLs in the
      // sub-Worker's HTML resolve correctly when served under /demo/turnstile/.
      const contentType = subResponse.headers.get('Content-Type') || '';
      if (contentType.includes('text/html')) {
        let html = await subResponse.text();
        html = html.replace('<head>', `<head>\n  <base href="${TURNSTILE_PREFIX}/">`);
        return new Response(html, {
          status: subResponse.status,
          headers: {
            'Content-Type': 'text/html;charset=UTF-8',
            ...SECURE_HEADERS,
          },
        });
      }

      // Pass non-HTML responses (JSON, etc.) through unchanged.
      return new Response(subResponse.body, {
        status: subResponse.status,
        headers: {
          ...Object.fromEntries(subResponse.headers.entries()),
          ...SECURE_HEADERS,
        },
      });
    }

    return new Response('Not Found', { status: 404, headers: SECURE_HEADERS });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Dashboard HTML
// ─────────────────────────────────────────────────────────────────────────────
function buildHubHTML() {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Cloudflare Demo Hub</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg:          #0b0b10;
      --surface:     #13131a;
      --surface-2:   #1c1c26;
      --border:      #2a2a3a;
      --text:        #e4e4f0;
      --text-muted:  #8888a8;
      --orange:      #f48120;
      --orange-dim:  #c4610f;
      --green:       #22c55e;
      --radius:      12px;
      --shadow:      0 4px 32px rgba(0,0,0,.55);
      --font:        -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }

    html { font-family: var(--font); background: var(--bg); color: var(--text); min-height: 100vh; }

    /* ── Nav ───────────────────────────────────────────────────────────────── */
    nav {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 2rem; height: 60px;
      background: var(--surface); border-bottom: 1px solid var(--border);
      position: sticky; top: 0; z-index: 10;
    }
    .nav-brand { display: flex; align-items: center; gap: .75rem; text-decoration: none; color: var(--text); }
    .nav-logo {
      width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
      background: var(--orange); border-radius: 8px; font-size: 1.2rem; font-weight: 900; color: #fff;
    }
    .nav-title { font-size: 1rem; font-weight: 600; letter-spacing: .02em; }
    .nav-badge {
      font-size: .68rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em;
      background: var(--surface-2); border: 1px solid var(--border); color: var(--text-muted);
      padding: 2px 8px; border-radius: 99px;
    }

    /* ── Hero ──────────────────────────────────────────────────────────────── */
    .hero {
      padding: 5rem 2rem 3rem;
      text-align: center;
      background: radial-gradient(ellipse 80% 50% at 50% -10%, rgba(244,129,32,.15) 0%, transparent 70%);
    }
    .hero-eyebrow {
      display: inline-flex; align-items: center; gap: .4rem;
      font-size: .75rem; font-weight: 600; text-transform: uppercase; letter-spacing: .1em;
      color: var(--orange); background: rgba(244,129,32,.1); border: 1px solid rgba(244,129,32,.25);
      padding: 4px 12px; border-radius: 99px; margin-bottom: 1.25rem;
    }
    .hero-eyebrow::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--orange); }
    .hero h1 { font-size: clamp(2rem, 5vw, 3.25rem); font-weight: 800; line-height: 1.15; margin-bottom: 1rem; }
    .hero h1 span { color: var(--orange); }
    .hero p { font-size: 1.1rem; color: var(--text-muted); max-width: 560px; margin: 0 auto 2.5rem; line-height: 1.7; }
    .hero-stats {
      display: inline-flex; gap: 2.5rem; padding: 1rem 2.5rem;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
    }
    .stat-item { text-align: center; }
    .stat-value { font-size: 1.5rem; font-weight: 800; color: var(--orange); }
    .stat-label { font-size: .72rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: .06em; margin-top: 2px; }

    /* ── Section ───────────────────────────────────────────────────────────── */
    section { max-width: 1100px; margin: 0 auto; padding: 3rem 2rem 5rem; }
    .section-header { margin-bottom: 2rem; }
    .section-header h2 { font-size: 1.4rem; font-weight: 700; }
    .section-header p  { color: var(--text-muted); margin-top: .4rem; font-size: .9rem; }

    /* ── Demo Grid ─────────────────────────────────────────────────────────── */
    .demo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 1.25rem; }

    .demo-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 1.75rem; display: flex; flex-direction: column; gap: 1rem;
      transition: border-color .2s, transform .2s, box-shadow .2s;
      text-decoration: none; color: inherit;
    }
    .demo-card:hover {
      border-color: var(--orange); transform: translateY(-3px);
      box-shadow: 0 8px 32px rgba(244,129,32,.18);
    }

    .card-header { display: flex; align-items: flex-start; justify-content: space-between; gap: .5rem; }
    .card-icon {
      width: 48px; height: 48px; border-radius: 10px;
      display: flex; align-items: center; justify-content: center; font-size: 1.6rem;
      background: rgba(244,129,32,.12); flex-shrink: 0;
    }
    .badge {
      font-size: .65rem; font-weight: 700; text-transform: uppercase; letter-spacing: .07em;
      padding: 3px 10px; border-radius: 99px; white-space: nowrap;
    }
    .badge-available { background: rgba(34,197,94,.15);  color: var(--green);      border: 1px solid rgba(34,197,94,.3); }
    .badge-soon      { background: rgba(148,163,184,.1); color: var(--text-muted); border: 1px solid var(--border); }

    .card-title { font-size: 1.05rem; font-weight: 700; }
    .card-desc  { font-size: .87rem; color: var(--text-muted); line-height: 1.65; flex: 1; }
    .card-tags  { display: flex; flex-wrap: wrap; gap: .4rem; }
    .tag {
      font-size: .68rem; font-weight: 600; text-transform: uppercase; letter-spacing: .05em;
      background: var(--surface-2); border: 1px solid var(--border); color: var(--text-muted);
      padding: 2px 8px; border-radius: 6px;
    }

    .card-action {
      display: flex; align-items: center; gap: .5rem;
      font-size: .85rem; font-weight: 600; color: var(--orange);
      border: none; background: none; cursor: pointer; padding: 0;
      transition: gap .2s;
    }
    .demo-card:hover .card-action { gap: .75rem; }
    .card-action-arrow { transition: transform .2s; }
    .demo-card:hover .card-action-arrow { transform: translateX(4px); }

    /* ── Architecture Diagram ─────────────────────────────────────────────── */
    .arch-box {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 2rem; margin-top: 1.5rem;
    }
    .arch-flow {
      display: flex; align-items: center; justify-content: center;
      flex-wrap: wrap; gap: .75rem; padding: 1rem 0;
    }
    .arch-node {
      background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px;
      padding: .75rem 1.25rem; text-align: center; min-width: 130px;
    }
    .arch-node-title  { font-size: .8rem; font-weight: 700; }
    .arch-node-sub    { font-size: .7rem; color: var(--text-muted); margin-top: 2px; }
    .arch-node.hub    { border-color: var(--orange); }
    .arch-node.hub .arch-node-title { color: var(--orange); }
    .arch-arrow { color: var(--text-muted); font-size: 1.1rem; user-select: none; }
    .arch-binding {
      font-size: .6rem; font-weight: 700; text-transform: uppercase; letter-spacing: .07em;
      color: var(--orange); display: block; margin-top: 4px;
      background: rgba(244,129,32,.08); border: 1px solid rgba(244,129,32,.2);
      border-radius: 4px; padding: 1px 6px;
    }

    /* ── Footer ────────────────────────────────────────────────────────────── */
    footer {
      border-top: 1px solid var(--border); padding: 1.5rem 2rem;
      display: flex; align-items: center; justify-content: space-between; flex-wrap: gap;
      color: var(--text-muted); font-size: .8rem;
    }
    footer a { color: var(--text-muted); text-decoration: none; }
    footer a:hover { color: var(--orange); }
    .footer-links { display: flex; gap: 1.5rem; }

    @media (max-width: 600px) {
      .hero { padding: 3rem 1.25rem 2rem; }
      .hero-stats { flex-direction: column; gap: 1rem; padding: 1rem 1.5rem; }
      nav { padding: 0 1.25rem; }
      footer { flex-direction: column; gap: .75rem; text-align: center; }
    }
  </style>
</head>
<body>

  <nav>
    <a class="nav-brand" href="/">
      <div class="nav-logo">CF</div>
      <span class="nav-title">Cloudflare Demo Hub</span>
    </a>
    <span class="nav-badge">Developer Platform</span>
  </nav>

  <div class="hero">
    <div class="hero-eyebrow">Interactive Demos</div>
    <h1>Build on the<br><span>Cloudflare Platform</span></h1>
    <p>Explore live, working demos of Cloudflare developer products. Each demo is a real microservice running on Workers, connected via Service Bindings.</p>
    <div class="hero-stats">
      <div class="stat-item">
        <div class="stat-value">3</div>
        <div class="stat-label">Workers</div>
      </div>
      <div class="stat-item">
        <div class="stat-value">2</div>
        <div class="stat-label">Service Bindings</div>
      </div>
      <div class="stat-item">
        <div class="stat-value">1</div>
        <div class="stat-label">D1 Database</div>
      </div>
    </div>
  </div>

  <section>
    <div class="section-header">
      <h2>Available Demos</h2>
      <p>Click any available demo to launch it — served privately via Service Bindings.</p>
    </div>

    <div class="demo-grid">

      <!-- Turnstile Demo -->
      <a class="demo-card" href="/demo/turnstile">
        <div class="card-header">
          <div class="card-icon">🛡️</div>
          <span class="badge badge-available">Available</span>
        </div>
        <div class="card-title">Cloudflare Turnstile</div>
        <div class="card-desc">
          A CAPTCHA-free bot protection widget. This demo shows a login form with
          Turnstile validation, credential checking via D1, and a private auth
          backend accessible only through a Service Binding.
        </div>
        <div class="card-tags">
          <span class="tag">Turnstile</span>
          <span class="tag">D1</span>
          <span class="tag">Service Binding</span>
          <span class="tag">Auth</span>
        </div>
        <div class="card-action">
          Launch Demo <span class="card-action-arrow">→</span>
        </div>
      </a>

      <!-- Coming Soon: KV -->
      <div class="demo-card" style="opacity:.55; cursor:default; pointer-events:none;">
        <div class="card-header">
          <div class="card-icon">⚡</div>
          <span class="badge badge-soon">Coming Soon</span>
        </div>
        <div class="card-title">Workers KV</div>
        <div class="card-desc">
          Globally distributed key-value store demo. Real-time read / write with
          edge caching, consistency model walkthrough, and performance benchmarks.
        </div>
        <div class="card-tags">
          <span class="tag">KV</span>
          <span class="tag">Caching</span>
          <span class="tag">Edge</span>
        </div>
      </div>

      <!-- Coming Soon: R2 -->
      <div class="demo-card" style="opacity:.55; cursor:default; pointer-events:none;">
        <div class="card-header">
          <div class="card-icon">🗄️</div>
          <span class="badge badge-soon">Coming Soon</span>
        </div>
        <div class="card-title">R2 Object Storage</div>
        <div class="card-desc">
          S3-compatible zero-egress object storage. Upload, retrieve, and stream
          files directly from the edge with no egress fees.
        </div>
        <div class="card-tags">
          <span class="tag">R2</span>
          <span class="tag">Storage</span>
          <span class="tag">Streaming</span>
        </div>
      </div>

    </div>

    <!-- Architecture Section -->
    <div class="section-header" style="margin-top: 4rem;">
      <h2>Architecture</h2>
      <p>How the three Workers communicate without any public URLs.</p>
    </div>

    <div class="arch-box">
      <div class="arch-flow">
        <div class="arch-node">
          <div class="arch-node-title">Browser</div>
          <div class="arch-node-sub">Public Internet</div>
        </div>
        <span class="arch-arrow">→</span>
        <div class="arch-node hub">
          <div class="arch-node-title">Hub Worker</div>
          <div class="arch-node-sub">cf-demo-hub</div>
        </div>
        <span class="arch-arrow">→</span>
        <div class="arch-node">
          <div class="arch-node-title">Turnstile Frontend</div>
          <div class="arch-node-sub">cf-demo-turnstile</div>
          <span class="arch-binding">Service Binding</span>
        </div>
        <span class="arch-arrow">→</span>
        <div class="arch-node">
          <div class="arch-node-title">Auth Backend</div>
          <div class="arch-node-sub">cf-demo-auth</div>
          <span class="arch-binding">Service Binding</span>
        </div>
        <span class="arch-arrow">→</span>
        <div class="arch-node">
          <div class="arch-node-title">D1 Database</div>
          <div class="arch-node-sub">cf-demo-users</div>
        </div>
      </div>
    </div>
  </section>

  <footer>
    <span>Built with Cloudflare Workers · Service Bindings · D1</span>
    <div class="footer-links">
      <a href="https://developers.cloudflare.com/workers/" target="_blank" rel="noopener">Workers Docs</a>
      <a href="https://developers.cloudflare.com/d1/" target="_blank" rel="noopener">D1 Docs</a>
      <a href="https://developers.cloudflare.com/turnstile/" target="_blank" rel="noopener">Turnstile Docs</a>
    </div>
  </footer>

</body>
</html>`;
}
