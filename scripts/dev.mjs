import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { runBuild } from './build.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
const HOST = '0.0.0.0';

/** In-Memory-Speicher für den lokalen SDK-v3.0-Host-Vorschauserver. */
const previewNotes = [
  {
    id: 'note_demo_1',
    scope_type: 'space',
    scope_id: 'space-team-1',
    title: 'Trainingsfokus Woche 12',
    content: 'Beispiel-Notiz im Space-Kontext mit Freigabe- und Anhangs-Unterstützung.',
    created_by: 'user-demo',
    updated_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 'note_demo_2',
    scope_type: 'user',
    scope_id: 'user-demo',
    title: 'Persönliche Checkliste',
    content: 'Eintrag im persönlichen Bereich („Mein Bereich“), der bei Vereinswechsel mitwandert.',
    created_by: 'user-demo',
    updated_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
];
const previewGrants = [];

const previewDb = {
  schemaName: 'plugin_templateplugin',
  async query(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (normalized.startsWith('SELECT COUNT(*)')) {
      const [scopeType, scopeId] = params;
      const count = previewNotes.filter(
        (n) => n.scope_type === scopeType && n.scope_id === scopeId
      ).length;
      return { rows: [{ count }], rowCount: 1 };
    }
    if (normalized.startsWith('INSERT INTO notes')) {
      const [id, scopeType, scopeId, title, content, createdBy] = params;
      const now = new Date().toISOString();
      const row = {
        id,
        scope_type: scopeType,
        scope_id: scopeId,
        title,
        content,
        created_by: createdBy,
        updated_at: now,
        created_at: now,
      };
      previewNotes.unshift(row);
      return { rows: [row], rowCount: 1 };
    }
    if (normalized.startsWith('DELETE FROM notes')) {
      const [id] = params;
      const idx = previewNotes.findIndex((n) => n.id === id);
      if (idx >= 0) previewNotes.splice(idx, 1);
      return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
    }
    if (normalized.includes('WHERE id = ANY($1')) {
      const ids = new Set(params[0] ?? []);
      const rows = previewNotes.filter((n) => ids.has(n.id));
      return { rows, rowCount: rows.length };
    }
    if (normalized.includes('WHERE id = $1 AND scope_type = $2')) {
      const [id, scopeType, scopeId] = params;
      const rows = previewNotes.filter(
        (n) => n.id === id && n.scope_type === scopeType && n.scope_id === scopeId
      );
      return { rows, rowCount: rows.length };
    }
    if (normalized.includes('WHERE id = $1')) {
      const [id] = params;
      const rows = previewNotes.filter((n) => n.id === id);
      return { rows, rowCount: rows.length };
    }
    if (normalized.includes('WHERE scope_type = $1 AND scope_id = $2')) {
      const [scopeType, scopeId] = params;
      const rows = previewNotes.filter(
        (n) => n.scope_type === scopeType && n.scope_id === scopeId
      );
      return { rows, rowCount: rows.length };
    }
    return { rows: [...previewNotes], rowCount: previewNotes.length };
  },
};

const previewGrantsScope = {
  async grant({ resourceType, resourceId, grantee, permission = 'read' }) {
    const existing = previewGrants.find(
      (g) =>
        g.resourceType === resourceType &&
        g.resourceId === resourceId &&
        g.granteePrincipal === grantee
    );
    if (existing) {
      existing.permission = permission;
      return existing;
    }
    const rec = {
      id: `grant_${Date.now()}`,
      pluginId: 'templateplugin',
      resourceType,
      resourceId,
      ownerPrincipal: 'user:user-demo',
      granteePrincipal: grantee,
      permission,
      grantedBy: 'user-demo',
      expiresAt: null,
      createdAt: new Date().toISOString(),
    };
    previewGrants.push(rec);
    return rec;
  },
  async revoke({ resourceType, resourceId, grantee }) {
    const idx = previewGrants.findIndex(
      (g) =>
        g.resourceType === resourceType &&
        g.resourceId === resourceId &&
        g.granteePrincipal === grantee
    );
    if (idx < 0) return false;
    previewGrants.splice(idx, 1);
    return true;
  },
  async listForResource(resourceType, resourceId) {
    return previewGrants.filter(
      (g) => g.resourceType === resourceType && g.resourceId === resourceId
    );
  },
  async listAccessibleForCurrentUser(resourceType) {
    return previewGrants.filter((g) => !resourceType || g.resourceType === resourceType);
  },
  async canCurrentUserAccess(resourceType, resourceId) {
    return previewGrants.some(
      (g) => g.resourceType === resourceType && g.resourceId === resourceId
    );
  },
};

const PREVIEW_SDK_SHIM = `
export const SIDELINE_SDK_VERSION = '3.0';
export function definierePlugin(plugin) { return plugin; }
export function definiereBackendPlugin(plugin) { return plugin; }
`;

let sharedReactBundlePromise = null;

/**
 * Bündelt react, react/jsx-runtime und react-dom/client in EINEM gemeinsamen Singleton-Bundle,
 * sodass Hooks im Browser garantiert dieselbe React-Instanz teilen und alle Named Exports vorliegen.
 */
async function getSharedReactBundle() {
  if (!sharedReactBundlePromise) {
    sharedReactBundlePromise = build({
      stdin: {
        contents: `
          import React from 'react';
          import * as jsxRuntime from 'react/jsx-runtime';
          import * as ReactDOMClient from 'react-dom/client';
          export { React, jsxRuntime, ReactDOMClient };
        `,
        resolveDir: ROOT_DIR,
        loader: 'js',
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      target: ['es2022'],
      define: { 'process.env.NODE_ENV': '"production"' },
    }).then((res) => res.outputFiles[0].text);
  }
  return sharedReactBundlePromise;
}

const PREVIEW_REACT_WRAPPER = `
import { React } from '/_preview/react-bundle.js';
export const {
  Children,
  Component,
  Fragment,
  PureComponent,
  StrictMode,
  Suspense,
  cloneElement,
  createContext,
  createElement,
  createRef,
  forwardRef,
  isValidElement,
  lazy,
  memo,
  startTransition,
  use,
  useActionState,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  version,
} = React;
export default React;
`;

const PREVIEW_JSX_RUNTIME_WRAPPER = `
import { jsxRuntime } from '/_preview/react-bundle.js';
export const Fragment = jsxRuntime.Fragment;
export const jsx = jsxRuntime.jsx;
export const jsxs = jsxRuntime.jsxs;
export const jsxDEV = jsxRuntime.jsxDEV ?? jsxRuntime.jsx;
export default jsxRuntime;
`;

const PREVIEW_REACT_DOM_CLIENT_WRAPPER = `
import { ReactDOMClient } from '/_preview/react-bundle.js';
export const createRoot = ReactDOMClient.createRoot;
export const hydrateRoot = ReactDOMClient.hydrateRoot;
export default ReactDOMClient;
`;

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

function renderPreviewHtml(manifest) {
  const safeName = String(manifest.name ?? 'Template-Referenz').replace(/[<>&"]/g, '');
  const safeId = String(manifest.id ?? 'templateplugin').replace(/[<>&"]/g, '');
  const safeVersion = String(manifest.version ?? '3.0.0').replace(/[<>&"]/g, '');
  const safeSdk = String(manifest.sdkVersion ?? '3.0').replace(/[<>&"]/g, '');

  return `<!doctype html>
<html lang="de" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} · SidelineOS v0.3.0 Host-Vorschau (SDK v${safeSdk})</title>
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
      --sl-bg-canvas: #0b0e11;
      --sl-bg-surface: #13171d;
      --sl-bg-surface-2: #192029;
      --sl-bg-active: #222b38;
      --sl-bg-hover: #1e2530;
      --sl-border: #232933;
      --sl-border-strong: #36404f;
      --sl-text-heading: #f8fafc;
      --sl-text-primary: #e2e8f0;
      --sl-text-muted: #94a3b8;
      --sl-text-subtle: #64748b;
      --sl-accent: #f59e0b;
      --sl-accent-contrast: #0b0e11;
      --sl-warning-text: #fbbf24;
      --sl-danger-text: #f87171;
    }
    [data-theme="light"] {
      --sl-bg-canvas: #f8fafc;
      --sl-bg-surface: #ffffff;
      --sl-bg-surface-2: #f1f5f9;
      --sl-bg-active: #e2e8f0;
      --sl-bg-hover: #f1f5f9;
      --sl-border: #dbe3ee;
      --sl-border-strong: #94a3b8;
      --sl-text-heading: #0f172a;
      --sl-text-primary: #1e293b;
      --sl-text-muted: #64748b;
      --sl-text-subtle: #94a3b8;
      --sl-accent: #d97706;
      --sl-accent-contrast: #ffffff;
      --sl-warning-text: #b45309;
      --sl-danger-text: #dc2626;
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--sl-bg-canvas);
      color: var(--sl-text-primary);
      line-height: 1.5;
    }
    h1, h2, h3, p, dl, dd, dt, ul, li { margin: 0; }
    ul { list-style: none; padding: 0; }
    hr { border: 0; border-top: 1px solid var(--sl-border); margin: 0; }
    .host-shell { max-width: 1120px; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; display: flex; flex-direction: column; gap: 1.25rem; }
    .host-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.875rem 1rem; border-radius: 0.75rem; border: 1px solid var(--sl-border); background: var(--sl-bg-surface); }
    .host-title { display: flex; flex-direction: column; gap: 0.125rem; }
    .host-title strong { font-size: 0.95rem; color: var(--sl-text-heading); }
    .host-title span { font-size: 0.75rem; color: var(--sl-text-muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .host-controls { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .sl-panel { border-radius: 0.75rem; border: 1px solid var(--sl-border); background: var(--sl-bg-surface); }
    .sl-card, .sl-card-interactive { border-radius: 0.75rem; border: 1px solid var(--sl-border); background: var(--sl-bg-surface); color: inherit; }
    .sl-card-interactive { cursor: pointer; transition: border-color 120ms ease, background-color 120ms ease; }
    .sl-card-interactive:hover { border-color: var(--sl-border-strong); background: var(--sl-bg-hover); }
    .sl-input { border-radius: 0.5rem; border: 1px solid var(--sl-border); background: var(--sl-bg-canvas); color: var(--sl-text-primary); padding: 0.5rem 0.75rem; font-size: 0.875rem; }
    .sl-btn-primary, .sl-btn-secondary, .sl-btn-ghost { appearance: none; border-radius: 0.5rem; padding: 0.45rem 0.85rem; font-size: 0.8rem; font-weight: 500; cursor: pointer; border: 1px solid var(--sl-border); }
    .sl-btn-primary { background: var(--sl-accent); border-color: var(--sl-accent); color: var(--sl-accent-contrast); }
    .sl-btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
    .sl-btn-secondary { background: var(--sl-bg-surface-2); color: var(--sl-text-heading); }
    .sl-btn-ghost { background: transparent; color: var(--sl-text-muted); border-color: transparent; }
    .sl-btn-ghost:hover { background: var(--sl-bg-hover); color: var(--sl-text-heading); }
    .w-full { width: 100%; }
    .min-w-0 { min-width: 0; }
    .min-w-\\[200px\\] { min-width: 200px; }
    .max-w-\\[220px\\] { max-width: 220px; }
    .flex { display: flex; }
    .inline-flex { display: inline-flex; }
    .flex-1 { flex: 1 1 0%; }
    .flex-wrap { flex-wrap: wrap; }
    .shrink-0 { flex-shrink: 0; }
    .items-start { align-items: flex-start; }
    .items-center { align-items: center; }
    .justify-between { justify-content: space-between; }
    .justify-end { justify-content: flex-end; }
    .gap-1\\.5 { gap: 0.375rem; }
    .gap-2 { gap: 0.5rem; }
    .gap-3 { gap: 0.75rem; }
    .gap-4 { gap: 1rem; }
    .grid { display: grid; }
    .grid-cols-1 { grid-template-columns: repeat(1, minmax(0, 1fr)); }
    .grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    @media (min-width: 640px) { .sm\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (min-width: 768px) { .md\\:grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (min-width: 1024px) {
      .lg\\:grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .lg\\:grid-cols-12 { grid-template-columns: repeat(12, minmax(0, 1fr)); }
      .lg\\:col-span-5 { grid-column: span 5 / span 5; }
      .lg\\:col-span-7 { grid-column: span 7 / span 7; }
    }
    .space-y-0\\.5 > * + * { margin-top: 0.125rem; }
    .space-y-1 > * + * { margin-top: 0.25rem; }
    .space-y-1\\.5 > * + * { margin-top: 0.375rem; }
    .space-y-2 > * + * { margin-top: 0.5rem; }
    .space-y-3 > * + * { margin-top: 0.75rem; }
    .space-y-4 > * + * { margin-top: 1rem; }
    .space-y-6 > * + * { margin-top: 1.5rem; }
    .p-4 { padding: 1rem; }
    .p-5 { padding: 1.25rem; }
    .px-2 { padding-left: 0.5rem; padding-right: 0.5rem; }
    .px-2\\.5 { padding-left: 0.625rem; padding-right: 0.625rem; }
    .px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
    .px-4 { padding-left: 1rem; padding-right: 1rem; }
    .py-0\\.5 { padding-top: 0.125rem; padding-bottom: 0.125rem; }
    .py-1 { padding-top: 0.25rem; padding-bottom: 0.25rem; }
    .py-1\\.5 { padding-top: 0.375rem; padding-bottom: 0.375rem; }
    .py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
    .py-2\\.5 { padding-top: 0.625rem; padding-bottom: 0.625rem; }
    .py-3 { padding-top: 0.75rem; padding-bottom: 0.75rem; }
    .pt-1 { padding-top: 0.25rem; }
    .pt-4 { padding-top: 1rem; }
    .rounded { border-radius: 0.25rem; }
    .rounded-md { border-radius: 0.375rem; }
    .rounded-lg { border-radius: 0.5rem; }
    .border { border: 1px solid var(--sl-border); }
    .border-t { border-top: 1px solid var(--sl-border); }
    .border-sl-border { border-color: var(--sl-border); }
    .border-sl-border-strong { border-color: var(--sl-border-strong); }
    .bg-sl-canvas { background-color: var(--sl-bg-canvas); }
    .bg-sl-surface { background-color: var(--sl-bg-surface); }
    .bg-sl-surface-2 { background-color: var(--sl-bg-surface-2); }
    .bg-sl-active { background-color: var(--sl-bg-active); }
    .hover\\:bg-sl-hover:hover { background-color: var(--sl-bg-hover); }
    .text-sl-heading { color: var(--sl-text-heading); }
    .text-sl-text { color: var(--sl-text-primary); }
    .text-sl-muted { color: var(--sl-text-muted); }
    .text-sl-subtle { color: var(--sl-text-subtle); }
    .text-sl-warning-text { color: var(--sl-warning-text); }
    .text-sl-danger-text { color: var(--sl-danger-text); }
    .text-left { text-align: left; }
    .text-xs { font-size: 0.75rem; line-height: 1rem; }
    .text-sm { font-size: 0.875rem; line-height: 1.25rem; }
    .text-lg { font-size: 1.125rem; line-height: 1.75rem; }
    .text-2xl { font-size: 1.5rem; line-height: 2rem; }
    .font-medium { font-weight: 500; }
    .font-semibold { font-weight: 600; }
    .font-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    .tracking-tight { letter-spacing: -0.025em; }
    .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .whitespace-pre-wrap { white-space: pre-wrap; }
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
        <button id="btn-scope" class="sl-btn-secondary" type="button">Scope: Space</button>
        <button id="btn-status" class="sl-btn-secondary" type="button">Status: ACTIVE</button>
        <button id="btn-locale" class="sl-btn-secondary" type="button">Sprache: DE</button>
        <button id="btn-theme" class="sl-btn-secondary" type="button">Theme: Dark</button>
      </div>
    </div>
    <main id="plugin-root"></main>
  </div>

  <script type="module">
    import { createRoot } from 'react-dom/client';
    import { jsx } from 'react/jsx-runtime';
    import plugin from '/dist/client.js';

    const state = {
      scopeType: 'space',
      spaceStatus: 'ACTIVE',
      locale: 'de',
      theme: 'dark',
      activeView: '',
    };

    const root = createRoot(document.getElementById('plugin-root'));
    const btnScope = document.getElementById('btn-scope');
    const btnStatus = document.getElementById('btn-status');
    const btnLocale = document.getElementById('btn-locale');
    const btnTheme = document.getElementById('btn-theme');

    function renderPlugin() {
      document.documentElement.dataset.theme = state.theme;
      btnScope.textContent = 'Scope: ' + (state.scopeType === 'space' ? 'Space' : 'Mein Bereich');
      btnStatus.textContent = 'Status: ' + state.spaceStatus;
      btnLocale.textContent = 'Sprache: ' + state.locale.toUpperCase();
      btnTheme.textContent = 'Theme: ' + (state.theme === 'dark' ? 'Dark' : 'Light');

      const isSpace = state.scopeType === 'space';
      const isReadOnly = isSpace && state.spaceStatus !== 'ACTIVE';
      const apiBaseUrl = isSpace
        ? '/api/v3/plugins/' + plugin.manifest.id + '/spaces/space-team-1'
        : '/api/v3/plugins/' + plugin.manifest.id + '/me';

      const ctx = {
        pluginId: plugin.manifest.id,
        activeScope: isSpace
          ? { type: 'space', id: 'space-team-1', spaceId: 'space-team-1' }
          : { type: 'user', id: 'user-demo' },
        space: isSpace
          ? {
              id: 'space-team-1',
              parentSpaceId: 'space-club-1',
              rootSpaceId: 'space-club-1',
              depth: 1,
              slug: '1-herren',
              name: '1. Herren',
              kind: 'team',
              description: 'Demo-Team-Space',
              accentColor: '#f59e0b',
              visibility: 'private',
              joinPolicy: 'invite_only',
              memberListVisibility: 'members',
              status: state.spaceStatus,
              lockOwnerNode: state.spaceStatus === 'LOCKED' ? 'camp-node-01' : null,
              lockExpiresAt: null,
              inheritParentAdmins: true,
              storageMode: 'inherit_parent',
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
              createdAt: '2026-01-01T00:00:00.000Z',
            }
          : null,
        spaceBreadcrumbs: isSpace
          ? [
              { id: 'space-club-1', name: 'FC Musterstadt', slug: 'fc-musterstadt', kind: 'club', depth: 0 },
              { id: 'space-team-1', name: '1. Herren', slug: '1-herren', kind: 'team', depth: 1 },
            ]
          : [],
        effectiveRole: isSpace ? 'SPACE_ADMIN' : null,
        isReadOnly,
        lockInfo:
          isSpace && state.spaceStatus === 'LOCKED'
            ? { ownerNode: 'camp-node-01', expiresAt: null }
            : null,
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
        userTags: ['Trainerstab', 'Offense'],
        memberSpaces: [
          {
            spaceId: 'space-club-1',
            parentSpaceId: null,
            rootSpaceId: 'space-club-1',
            depth: 0,
            slug: 'fc-musterstadt',
            name: 'FC Musterstadt',
            kind: 'club',
            accentColor: '#f59e0b',
            status: 'ACTIVE',
            effectiveRole: 'SPACE_ADMIN',
            inheritedFromAncestor: false,
            tags: [],
          },
          {
            spaceId: 'space-team-1',
            parentSpaceId: 'space-club-1',
            rootSpaceId: 'space-club-1',
            depth: 1,
            slug: '1-herren',
            name: '1. Herren',
            kind: 'team',
            accentColor: '#f59e0b',
            status: state.spaceStatus,
            effectiveRole: 'SPACE_ADMIN',
            inheritedFromAncestor: true,
            tags: ['Trainerstab'],
          },
        ],
        activeView: state.activeView,
        navigateToView: (routeSegment) => {
          state.activeView = routeSegment ?? '';
          renderPlugin();
        },
        navigateToUri: () => true,
        locale: state.locale,
        apiBaseUrl,
        apiFetch: (subPfad, init) => {
          const normalized = subPfad.startsWith('/') ? subPfad : '/' + subPfad;
          const sep = normalized.includes('?') ? '&' : '?';
          return fetch(apiBaseUrl + normalized + sep + '_status=' + state.spaceStatus, init);
        },
      };

      if (plugin.HauptAnsicht) {
        root.render(jsx(plugin.HauptAnsicht, { ctx }));
      }
    }

    btnScope.addEventListener('click', () => {
      state.scopeType = state.scopeType === 'space' ? 'user' : 'space';
      renderPlugin();
    });
    btnStatus.addEventListener('click', () => {
      state.spaceStatus =
        state.spaceStatus === 'ACTIVE'
          ? 'ARCHIVED'
          : state.spaceStatus === 'ARCHIVED'
            ? 'LOCKED'
            : 'ACTIVE';
      renderPlugin();
    });
    btnLocale.addEventListener('click', () => {
      state.locale = state.locale === 'de' ? 'en' : 'de';
      renderPlugin();
    });
    btnTheme.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      renderPlugin();
    });

    renderPlugin();
  </script>
</body>
</html>`;
}

await runBuild();
let loadedBackend = (await import(`${pathToFileURL(path.join(DIST_DIR, 'server.js')).href}?t=${Date.now()}`)).default;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const manifest = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(renderPreviewHtml(manifest));
      return;
    }

    if (url.pathname === '/dist/client.js') {
      await runBuild();
      loadedBackend = (await import(`${pathToFileURL(path.join(DIST_DIR, 'server.js')).href}?t=${Date.now()}`)).default;
      const code = await fs.readFile(path.join(DIST_DIR, 'client.js'), 'utf8');
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' });
      res.end(code);
      return;
    }

    if (url.pathname === '/plugin.json') {
      const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(raw);
      return;
    }

    if (url.pathname === '/_preview/sdk.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_SDK_SHIM);
      return;
    }
    if (url.pathname === '/_preview/react-bundle.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(await getSharedReactBundle());
      return;
    }
    if (url.pathname === '/_preview/react.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_REACT_WRAPPER);
      return;
    }
    if (url.pathname === '/_preview/jsx-runtime.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_JSX_RUNTIME_WRAPPER);
      return;
    }
    if (url.pathname === '/_preview/react-dom-client.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(PREVIEW_REACT_DOM_CLIENT_WRAPPER);
      return;
    }

    // Live-Routing gegen den echten gebauten dist/server.js Backend-Handler
    const apiMatch = url.pathname.match(/^\/api\/v3\/plugins\/templateplugin\/(me|spaces\/([^/]+))(.*)$/);
    if (apiMatch && loadedBackend?.handleRequest) {
      const isMe = apiMatch[1] === 'me';
      const spaceId = apiMatch[2] ?? undefined;
      const subPath = apiMatch[3] || '/';
      const spaceStatus = url.searchParams.get('_status') || 'ACTIVE';
      const isReadOnly = !isMe && spaceStatus !== 'ACTIVE';
      const body = req.method !== 'GET' && req.method !== 'HEAD' ? await readJsonBody(req) : undefined;

      const reply = await loadedBackend.handleRequest(
        {
          method: req.method ?? 'GET',
          path: subPath,
          scope: isMe ? 'user' : 'space',
          params: {},
          query: Object.fromEntries(url.searchParams.entries()),
          body,
        },
        {
          pluginId: 'templateplugin',
          manifest: loadedBackend.manifest,
          db: previewDb,
          grants: previewGrantsScope,
          metrics: { async increment() {} },
          user: {
            uuid: 'user-demo',
            benutzername: 'alex.trainer',
            vollerName: 'Alex Trainer',
            email: 'coach@musterstadt.example',
            istSysadmin: false,
            preferredLocale: 'de',
            metadata: {},
            erstelltAm: '2026-01-01T00:00:00.000Z',
          },
          locale: 'de',
          activeScope: isMe
            ? { type: 'user', id: 'user-demo' }
            : { type: 'space', id: spaceId, spaceId },
          space: isMe
            ? null
            : {
                id: spaceId,
                parentSpaceId: 'space-club-1',
                rootSpaceId: 'space-club-1',
                depth: 1,
                slug: '1-herren',
                name: '1. Herren',
                kind: 'team',
                description: 'Demo-Team',
                accentColor: '#f59e0b',
                visibility: 'private',
                joinPolicy: 'invite_only',
                memberListVisibility: 'members',
                status: spaceStatus,
                lockOwnerNode: spaceStatus === 'LOCKED' ? 'camp-node-01' : null,
                lockExpiresAt: null,
                inheritParentAdmins: true,
                storageMode: 'inherit_parent',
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
                createdAt: '2026-01-01T00:00:00.000Z',
              },
          spaceBreadcrumbs: [],
          effectiveRole: isMe ? null : 'SPACE_ADMIN',
          isReadOnly,
          lockInfo:
            !isMe && spaceStatus === 'LOCKED'
              ? { ownerNode: 'camp-node-01', expiresAt: null }
              : null,
          userTags: ['Trainerstab'],
          memberSpaces: [
            {
              spaceId: 'space-club-1',
              parentSpaceId: null,
              rootSpaceId: 'space-club-1',
              depth: 0,
              slug: 'fc-musterstadt',
              name: 'FC Musterstadt',
              kind: 'club',
              accentColor: '#f59e0b',
              status: 'ACTIVE',
              effectiveRole: 'SPACE_ADMIN',
              inheritedFromAncestor: false,
              tags: [],
            },
            {
              spaceId: 'space-team-1',
              parentSpaceId: 'space-club-1',
              rootSpaceId: 'space-club-1',
              depth: 1,
              slug: '1-herren',
              name: '1. Herren',
              kind: 'team',
              accentColor: '#f59e0b',
              status: spaceStatus,
              effectiveRole: 'SPACE_ADMIN',
              inheritedFromAncestor: true,
              tags: ['Trainerstab'],
            },
          ],
          hasPermission: (p) => loadedBackend.manifest.permissions.includes(p),
          hasApprovedCapability: () => false,
        }
      );

      res.writeHead(reply.status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify(reply.body ?? null));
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
  console.log(`SidelineOS SDK v3.0 Plugin Preview Server läuft auf http://${HOST}:${PORT}`);
});
