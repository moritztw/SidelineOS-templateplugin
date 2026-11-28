import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
const HOST = '0.0.0.0';

const CORE_IMPORTMAP_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  '@sidelineos/plugin-sdk',
];

async function buildClientBundle() {
  await fs.mkdir(DIST_DIR, { recursive: true });
  await build({
    entryPoints: [path.join(ROOT_DIR, 'src/client.tsx')],
    outfile: path.join(DIST_DIR, 'client.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    sourcemap: false,
    minify: false,
    external: CORE_IMPORTMAP_EXTERNALS,
  });
}

const PREVIEW_SDK_SHIM = `
export const SIDELINE_SDK_VERSION = '2.0';
export function definierePlugin(plugin) {
  return plugin;
}
export function definiereBackendPlugin(plugin) {
  return plugin;
}
`;

const PREVIEW_JSX_RUNTIME_SHIM = `
export const Fragment = Symbol.for('react.fragment');

export function jsx(type, props, key) {
  return { $$typeof: Symbol.for('react.element'), type, props: props ?? {}, key: key ?? null };
}

export const jsxs = jsx;
export const jsxDEV = jsx;

function toDomNode(vnode) {
  if (vnode === null || vnode === undefined || typeof vnode === 'boolean') {
    return document.createTextNode('');
  }
  if (typeof vnode === 'string' || typeof vnode === 'number') {
    return document.createTextNode(String(vnode));
  }
  if (Array.isArray(vnode)) {
    const frag = document.createDocumentFragment();
    for (const child of vnode) frag.appendChild(toDomNode(child));
    return frag;
  }
  if (vnode.type === Fragment) {
    return toDomNode(vnode.props?.children);
  }
  if (typeof vnode.type === 'function') {
    return toDomNode(vnode.type(vnode.props ?? {}));
  }
  const el = document.createElement(vnode.type);
  const props = vnode.props ?? {};
  for (const [key, val] of Object.entries(props)) {
    if (key === 'children' || val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      el.setAttribute('class', String(val));
    } else if (key === 'style' && typeof val === 'object') {
      Object.assign(el.style, val);
    } else if (key.startsWith('on') && typeof val === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(val));
    }
  }
  if (props.children !== undefined) {
    el.appendChild(toDomNode(props.children));
  }
  return el;
}

export function renderInto(container, vnode) {
  container.replaceChildren(toDomNode(vnode));
}
`;

const PREVIEW_REACT_SHIM = `
import { Fragment, jsx } from '/_preview/jsx-runtime.js';
export { Fragment };
export function createElement(type, props, ...children) {
  return jsx(type, { ...(props ?? {}), children: children.length <= 1 ? children[0] : children });
}
export default { Fragment, createElement };
`;

const PREVIEW_REACT_DOM_CLIENT_SHIM = `
import { renderInto } from '/_preview/jsx-runtime.js';
export function createRoot(container) {
  return {
    render(vnode) {
      renderInto(container, vnode);
    },
    unmount() {
      container.replaceChildren();
    },
  };
}
export default { createRoot };
`;

function renderPreviewHtml(manifest) {
  const safeName = String(manifest.name ?? 'Template Plugin').replace(/[<>&"]/g, '');
  const safeId = String(manifest.id ?? 'templateplugin').replace(/[<>&"]/g, '');
  const safeVersion = String(manifest.version ?? '2.0.0').replace(/[<>&"]/g, '');
  const safeSdk = String(manifest.sdkVersion ?? '2.0').replace(/[<>&"]/g, '');

  return `<!doctype html>
<html lang="de" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} · SidelineOS Plugin Preview (SDK v${safeSdk})</title>
  <script type="importmap">
    {
      "imports": {
        "react": "/_preview/react.js",
        "react/jsx-runtime": "/_preview/jsx-runtime.js",
        "react-dom": "/_preview/react-dom-client.js",
        "react-dom/client": "/_preview/react-dom-client.js",
        "@sidelineos/plugin-sdk": "/_preview/sdk.js"
      }
    }
  </script>
  <style>
    :root, [data-theme="dark"] {
      --sl-canvas: #0b0f17;
      --sl-surface: #121826;
      --sl-elevated: #1a2234;
      --sl-border: #263148;
      --sl-heading: #f8fafc;
      --sl-primary: #e2e8f0;
      --sl-muted: #94a3b8;
      --sl-accent: #38bdf8;
      --sl-warning-text: #fbbf24;
    }
    [data-theme="light"] {
      --sl-canvas: #f8fafc;
      --sl-surface: #ffffff;
      --sl-elevated: #f1f5f9;
      --sl-border: #dbe3ee;
      --sl-heading: #0f172a;
      --sl-primary: #1e293b;
      --sl-muted: #64748b;
      --sl-accent: #0284c7;
      --sl-warning-text: #b45309;
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--sl-canvas);
      color: var(--sl-primary);
      line-height: 1.5;
    }
    .host-shell {
      max-width: 960px;
      margin: 0 auto;
      padding: 2rem 1.25rem 3rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .host-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.875rem 1rem;
      border-radius: 0.75rem;
      border: 1px solid var(--sl-border);
      background: var(--sl-surface);
    }
    .host-title {
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
    }
    .host-title strong {
      font-size: 0.95rem;
      color: var(--sl-heading);
    }
    .host-title span {
      font-size: 0.75rem;
      color: var(--sl-muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .host-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .host-btn {
      appearance: none;
      border: 1px solid var(--sl-border);
      background: var(--sl-elevated);
      color: var(--sl-primary);
      border-radius: 0.5rem;
      padding: 0.375rem 0.65rem;
      font-size: 0.75rem;
      font-weight: 500;
      cursor: pointer;
    }
    .host-btn[aria-pressed="true"] {
      border-color: var(--sl-accent);
      color: var(--sl-heading);
    }

    /* Semantic SidelineOS utility classes used by the plugin */
    .rounded-xl { border-radius: 0.75rem; }
    .rounded-lg { border-radius: 0.5rem; }
    .rounded-md { border-radius: 0.375rem; }
    .border { border: 1px solid var(--sl-border); }
    .border-sl-border { border-color: var(--sl-border); }
    .bg-sl-surface { background-color: var(--sl-surface); }
    .bg-sl-canvas { background-color: var(--sl-canvas); }
    .bg-sl-elevated { background-color: var(--sl-elevated); }
    .text-sl-heading { color: var(--sl-heading); }
    .text-sl-primary { color: var(--sl-primary); }
    .text-sl-muted { color: var(--sl-muted); }
    .text-sl-warning-text { color: var(--sl-warning-text); }
    .p-6 { padding: 1.5rem; }
    .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
    .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
    .px-2\\.5 { padding-left: 0.625rem; padding-right: 0.625rem; }
    .py-1 { padding-top: 0.25rem; padding-bottom: 0.25rem; }
    .space-y-4 > * + * { margin-top: 1rem; }
    .space-y-1 > * + * { margin-top: 0.25rem; }
    .flex { display: flex; }
    .flex-wrap { flex-wrap: wrap; }
    .items-start { align-items: flex-start; }
    .justify-between { justify-content: space-between; }
    .gap-3 { gap: 0.75rem; }
    .grid { display: grid; }
    .grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)); }
    @media (min-width: 640px) {
      .sm\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (min-width: 1024px) {
      .lg\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    .text-base { font-size: 1rem; line-height: 1.5rem; }
    .text-sm { font-size: 0.875rem; line-height: 1.25rem; }
    .text-xs { font-size: 0.75rem; line-height: 1rem; }
    .font-semibold { font-weight: 600; }
    .font-medium { font-weight: 500; }
    .font-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    h2, p, dl, dd, dt { margin: 0; }
  </style>
</head>
<body>
  <div class="host-shell">
    <div class="host-bar">
      <div class="host-title">
        <strong>SidelineOS Host-Vorschau · ${safeName}</strong>
        <span>${safeId} · v${safeVersion} · SDK v${safeSdk}</span>
      </div>
      <div class="host-controls">
        <button id="btn-locale" class="host-btn" type="button">Sprache: DE</button>
        <button id="btn-theme" class="host-btn" type="button">Theme: Dark</button>
        <button id="btn-readonly" class="host-btn" type="button" aria-pressed="false">Lesemodus: Aus</button>
      </div>
    </div>
    <main id="plugin-root"></main>
  </div>

  <script type="module">
    import { createRoot } from 'react-dom/client';
    import { jsx } from 'react/jsx-runtime';
    import plugin from '/dist/client.js';

    const state = {
      locale: 'de',
      theme: 'dark',
      isReadOnly: false,
      activeView: 'overview',
    };

    const root = createRoot(document.getElementById('plugin-root'));
    const btnLocale = document.getElementById('btn-locale');
    const btnTheme = document.getElementById('btn-theme');
    const btnReadOnly = document.getElementById('btn-readonly');

    function renderPlugin() {
      document.documentElement.dataset.theme = state.theme;
      btnLocale.textContent = 'Sprache: ' + state.locale.toUpperCase();
      btnTheme.textContent = 'Theme: ' + (state.theme === 'dark' ? 'Dark' : 'Light');
      btnReadOnly.textContent = 'Lesemodus: ' + (state.isReadOnly ? 'An' : 'Aus');
      btnReadOnly.setAttribute('aria-pressed', String(state.isReadOnly));

      const ctx = {
        pluginId: plugin.manifest.id,
        club: {
          id: 'club-demo',
          slug: 'fc-musterstadt',
          name: 'FC Musterstadt',
          speicher: {
            nodeId: 'default',
            quotaBytes: null,
            usedBytes: 0,
            softLimitPercent: 90,
            auslastungProzent: null,
            softLimitErreicht: false,
            hardLimitErreicht: false,
          },
          metadata: {},
          erstelltAm: '2026-01-01T00:00:00.000Z',
        },
        team: {
          id: 'team-demo',
          clubId: 'club-demo',
          slug: '1-herren',
          name: '1. Herren',
          status: state.isReadOnly ? 'ARCHIVED' : 'ACTIVE',
          akzentFarbe: '#38bdf8',
          metadata: {},
          erstelltAm: '2026-01-01T00:00:00.000Z',
        },
        isReadOnly: state.isReadOnly,
        clubRolle: 'CLUB_ADMIN',
        effektiveTeamRolle: 'TEAM_ADMIN',
        user: {
          uuid: 'user-demo',
          benutzername: 'alex.trainer',
          vollerName: 'Alex Trainer',
          email: 'coach@musterstadt.example',
          istSysadmin: false,
          preferredLocale: state.locale,
          metadata: {},
          erstelltAm: '2026-01-01T00:00:00.000Z',
        },
        userGroups: ['Trainerstab', 'Kader'],
        activeView: state.activeView,
        navigateToView: (routeSegment) => {
          state.activeView = routeSegment || 'overview';
          renderPlugin();
        },
        locale: state.locale,
        apiBaseUrl: '/api/v2/plugins/' + plugin.manifest.id + '/teams/team-demo',
        apiFetch: async () => new Response(null, { status: 204 }),
      };

      if (plugin.HauptAnsicht) {
        root.render(jsx(plugin.HauptAnsicht, { ctx }));
      }
    }

    btnLocale.addEventListener('click', () => {
      state.locale = state.locale === 'de' ? 'en' : 'de';
      renderPlugin();
    });
    btnTheme.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      renderPlugin();
    });
    btnReadOnly.addEventListener('click', () => {
      state.isReadOnly = !state.isReadOnly;
      renderPlugin();
    });

    renderPlugin();
  </script>
</body>
</html>`;
}

await buildClientBundle();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const manifestRaw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
      const manifest = JSON.parse(manifestRaw);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(renderPreviewHtml(manifest));
      return;
    }

    if (url.pathname === '/dist/client.js') {
      await buildClientBundle();
      const code = await fs.readFile(path.join(DIST_DIR, 'client.js'), 'utf8');
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' });
      res.end(code);
      return;
    }

    if (url.pathname === '/plugin.json') {
      const manifestRaw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(manifestRaw);
      return;
    }

    if (url.pathname === '/_preview/sdk.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_SDK_SHIM);
      return;
    }

    if (url.pathname === '/_preview/jsx-runtime.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_JSX_RUNTIME_SHIM);
      return;
    }

    if (url.pathname === '/_preview/react.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_REACT_SHIM);
      return;
    }

    if (url.pathname === '/_preview/react-dom-client.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_REACT_DOM_CLIENT_SHIM);
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Preview Server Error: ${err instanceof Error ? err.message : String(err)}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SidelineOS Plugin Preview Server läuft auf http://${HOST}:${PORT}`);
});
