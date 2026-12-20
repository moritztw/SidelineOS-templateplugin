import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

const GUELTIGE_CATALOG_CATEGORIES = new Set([
  'core',
  'dev',
  'tactics',
  'creation',
  'organisation',
  'community',
  'data',
]);

const GUELTIGE_NAV_SECTIONS = new Set([
  'overview',
  'organisation',
  'tactics',
  'creation',
  'members',
  'community',
  'tools',
]);

const GUELTIGE_PERMISSIONS = new Set([
  'db:plugin-schema',
  'storage:user-rw',
  'storage:space-rw',
  'notifications:send',
  'notifications:channel',
  'share:public-links',
  'grants:manage',
  'metrics:emit',
  'theme:presets',
  'ui:home-widget',
  'ui:profile-tab',
  'ui:entity-slot',
  'ui:entity-embed',
  'entities:data-export',
  'ui:account-panel',
  'ui:space-panel',
  'ui:system-panel',
  'storage:provider',
  'storage:driver',
  'core:org-manage',
  'core:users-manage',
  'core:plugins-manage',
  'core:storage-quota-manage',
  'core:storage-nodes-manage',
  'core:analytics-read',
  'core:space-lock',
  'public:routes',
  'dev:git-install',
]);

const GUELTIGE_ICONS = new Set([
  'film',
  'book-open',
  'clipboard-check',
  'layers',
  'puzzle',
  'users',
  'hard-drive',
  'mail',
  'store',
  'git-branch',
  'shield',
  'calendar',
  'bar-chart-3',
  'activity',
  'share-2',
  'clock',
  'file-text',
  'globe',
  'building-2',
  'folder-tree',
  'sparkles',
]);

const GUELTIGE_SURFACES = new Set(['app', 'headless', 'system']);
const GUELTIGE_SCOPES = new Set(['user', 'space', 'global']);
const GUELTIGE_ENTITY_MODES = new Set(['chip', 'card', 'embed', 'stage']);
const GUELTIGE_SUBJECT_MODES = new Set(['viewer', 'space', 'pin_creator', 'member']);

test('plugin.json erfüllt alle Validierungsregeln von SidelineOS-Core v0.3.0 (SDK v3.0)', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.match(manifest.id, /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/);
  assert.ok(manifest.name.trim().length > 0);
  assert.ok(manifest.kurzbeschreibung.trim().length > 0);
  assert.match(manifest.version, /^[a-zA-Z0-9._+-]{1,48}$/);
  assert.equal(manifest.version.includes('..'), false);
  assert.equal(manifest.sdkVersion, '3.0');
  assert.equal(manifest.minCoreVersion, '0.3.0');
  assert.ok(GUELTIGE_CATALOG_CATEGORIES.has(manifest.catalogCategory));
  assert.equal(manifest.catalogCategory, 'dev');
  assert.ok(GUELTIGE_ICONS.has(manifest.icon));
  assert.equal(manifest.repositoryUrl, 'https://github.com/moritztw/SidelineOS-templateplugin');

  assert.ok(Array.isArray(manifest.permissions));
  for (const perm of manifest.permissions) {
    assert.ok(GUELTIGE_PERMISSIONS.has(perm), `Unbekannte SDK-v3-Permission: ${perm}`);
  }

  // Navigation prüfen
  assert.ok(manifest.navigation && typeof manifest.navigation === 'object');
  assert.ok(GUELTIGE_SURFACES.has(manifest.navigation.surface));
  assert.equal(manifest.navigation.surface, 'app');
  assert.ok(GUELTIGE_NAV_SECTIONS.has(manifest.navigation.section));
  assert.equal(manifest.navigation.section, 'tools');
  assert.deepEqual(manifest.navigation.scopes, ['user', 'space']);
  for (const scope of manifest.navigation.scopes) {
    assert.ok(GUELTIGE_SCOPES.has(scope), `Unbekannter Scope: ${scope}`);
  }
  assert.ok(
    manifest.navigation.sidebarGroups && manifest.navigation.sidebarGroups.length <= 3,
    'Maximal 3 Sidebar-Gruppen erlaubt'
  );
  for (const group of manifest.navigation.sidebarGroups) {
    assert.ok(group.id && group.label && Array.isArray(group.items));
    for (const item of group.items) {
      assert.match(item.routeSegment, /^([a-z0-9-]+)?$/);
    }
  }

  // Säule-1-Entitäten & Presets prüfen
  assert.ok(Array.isArray(manifest.entities) && manifest.entities.length <= 24);
  for (const ent of manifest.entities) {
    assert.match(ent.type, /^[a-z0-9][a-z0-9_-]{0,39}$/);
    assert.ok(ent.label.trim().length > 0);
    for (const mode of ent.modes ?? []) {
      assert.ok(GUELTIGE_ENTITY_MODES.has(mode));
    }
    if (ent.kind === 'preset') {
      assert.match(ent.presetId, /^[a-z0-9][a-z0-9_-]{0,63}$/);
      for (const sm of ent.allowedSubjectModes ?? []) {
        assert.ok(GUELTIGE_SUBJECT_MODES.has(sm));
      }
      if (ent.defaultSubjectMode) {
        assert.ok(ent.allowedSubjectModes.includes(ent.defaultSubjectMode));
      }
    }
  }
});

test('dist/client.js ist ein gültiges SDK-v3.0-ESM-Bundle mit Core-Externals und Theme-2.0-Tokens', async () => {
  const bundleCode = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'), 'utf8');

  assert.match(bundleCode, /from\s+["']@sidelineos\/plugin-sdk["']/);
  assert.match(bundleCode, /from\s+["']react["']/);
  assert.match(bundleCode, /from\s+["']react\/jsx-runtime["']/);
  assert.match(bundleCode, /\bdefinierePlugin\b/);
  assert.match(bundleCode, /\bHauptAnsicht\b/);
  assert.match(bundleCode, /\bEntityEmbed\b/);
  assert.match(bundleCode, /\bw-full\b/);
  assert.match(bundleCode, /\btext-sl-heading\b/);
  assert.match(bundleCode, /\btext-sl-text\b/);
  assert.match(bundleCode, /\btext-sl-muted\b/);
  assert.match(bundleCode, /\bsl-panel\b/);
  assert.match(bundleCode, /\bfont-mono tabular-nums\b/);
  assert.doesNotMatch(bundleCode, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(bundleCode, /\bwindow\.(alert|confirm|prompt|open)\b/);
  assert.doesNotMatch(bundleCode, /\b(?:bg|text|border)-slate-\d+/);
  assert.match(bundleCode, /export\s*\{[\s\S]*default[\s\S]*\}/);
});

test('dist/server.js läuft autark (Zero-Runtime-SDK) und erfüllt CRUD-, Grant-, Metrik-, Read-Only- und Entity-Verträge', async () => {
  const serverPath = path.join(ROOT_DIR, 'dist/server.js');
  const serverCode = await fs.readFile(serverPath, 'utf8');
  assert.doesNotMatch(
    serverCode,
    /from\s+["']@sidelineos\/plugin-sdk["']/,
    'dist/server.js darf keinen Runtime-Import von @sidelineos/plugin-sdk enthalten'
  );

  const mod = await import(`${pathToFileURL(serverPath).href}?t=${Date.now()}`);
  const backend = mod.backendPlugin ?? mod.default;
  assert.equal(backend.manifest.id, 'templateplugin');
  assert.ok(Array.isArray(backend.migrations) && backend.migrations.length >= 1);
  assert.equal(typeof backend.handleRequest, 'function');
  assert.equal(typeof backend.searchEntities, 'function');
  assert.equal(typeof backend.listPickableEntities, 'function');
  assert.equal(typeof backend.resolveEntities, 'function');

  // Minimaler In-Memory-Mock für DB, Grants & Metrics
  const rows = [];
  const grants = [];
  const metrics = [];

  const mockDb = {
    schemaName: 'plugin_templateplugin',
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT COUNT(*)')) {
        const count = rows.filter((r) => r.scope_type === params[0] && r.scope_id === params[1]).length;
        return { rows: [{ count }], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO notes')) {
        const now = '2026-12-20T10:00:00.000Z';
        const row = {
          id: params[0],
          scope_type: params[1],
          scope_id: params[2],
          title: params[3],
          content: params[4],
          created_by: params[5],
          updated_at: now,
          created_at: now,
        };
        rows.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('DELETE FROM notes')) {
        const idx = rows.findIndex((r) => r.id === params[0]);
        if (idx >= 0) rows.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }
      if (q.includes('ILIKE')) {
        const term = String(params.find((p) => typeof p === 'string' && p.startsWith('%')) ?? '')
          .replace(/%/g, '')
          .toLowerCase();
        const found = rows.filter(
          (r) => r.title.toLowerCase().includes(term) || r.content.toLowerCase().includes(term)
        );
        return { rows: found, rowCount: found.length };
      }
      if (q.includes('WHERE id = $1 AND scope_type = $2')) {
        const found = rows.filter(
          (r) => r.id === params[0] && r.scope_type === params[1] && r.scope_id === params[2]
        );
        return { rows: found, rowCount: found.length };
      }
      if (q.includes('WHERE id = $1')) {
        const found = rows.filter((r) => r.id === params[0]);
        return { rows: found, rowCount: found.length };
      }
      if (q.includes('WHERE id = ANY')) {
        const set = new Set(params[0] ?? []);
        const found = rows.filter((r) => set.has(r.id));
        return { rows: found, rowCount: found.length };
      }
      if (q.includes('WHERE scope_type = $1 AND scope_id = $2')) {
        const found = rows.filter((r) => r.scope_type === params[0] && r.scope_id === params[1]);
        return { rows: found, rowCount: found.length };
      }
      return { rows: [...rows], rowCount: rows.length };
    },
  };

  const mockGrants = {
    async grant({ resourceType, resourceId, grantee, permission = 'read' }) {
      const rec = {
        id: `g_${grants.length + 1}`,
        pluginId: 'templateplugin',
        resourceType,
        resourceId,
        ownerPrincipal: 'space:space-1',
        granteePrincipal: grantee,
        permission,
        grantedBy: 'user-1',
        expiresAt: null,
        createdAt: '2026-12-20T10:00:00.000Z',
      };
      grants.push(rec);
      return rec;
    },
    async revoke({ resourceType, resourceId, grantee }) {
      const idx = grants.findIndex(
        (g) => g.resourceType === resourceType && g.resourceId === resourceId && g.granteePrincipal === grantee
      );
      if (idx < 0) return false;
      grants.splice(idx, 1);
      return true;
    },
    async listForResource(resourceType, resourceId) {
      return grants.filter((g) => g.resourceType === resourceType && g.resourceId === resourceId);
    },
    async listAccessibleForCurrentUser() {
      return grants;
    },
    async canCurrentUserAccess() {
      return false;
    },
  };

  const makeCtx = (overrides = {}) => ({
    pluginId: 'templateplugin',
    manifest: backend.manifest,
    db: mockDb,
    grants: mockGrants,
    metrics: {
      async increment(key, amount = 1) {
        metrics.push({ key, amount });
      },
    },
    user: {
      uuid: 'user-1',
      benutzername: 'coach',
      vollerName: 'Alex Coach',
      email: 'coach@example.org',
      istSysadmin: false,
      preferredLocale: 'de',
      metadata: {},
      erstelltAm: '2026-01-01T00:00:00.000Z',
    },
    locale: 'de',
    activeScope: { type: 'space', id: 'space-1', spaceId: 'space-1' },
    space: {
      id: 'space-1',
      parentSpaceId: null,
      rootSpaceId: 'space-1',
      depth: 0,
      slug: 'team-a',
      name: 'Team A',
      kind: 'team',
      description: '',
      accentColor: '#f59e0b',
      visibility: 'private',
      joinPolicy: 'invite_only',
      memberListVisibility: 'members',
      status: 'ACTIVE',
      inheritParentAdmins: true,
      storageMode: 'own',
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
    effectiveRole: 'SPACE_ADMIN',
    isReadOnly: false,
    lockInfo: null,
    userTags: ['Staff'],
    memberSpaces: [
      {
        spaceId: 'space-1',
        parentSpaceId: null,
        rootSpaceId: 'space-1',
        depth: 0,
        slug: 'team-a',
        name: 'Team A',
        kind: 'team',
        accentColor: '#f59e0b',
        status: 'ACTIVE',
        effectiveRole: 'SPACE_ADMIN',
        inheritedFromAncestor: false,
        tags: [],
      },
    ],
    hasPermission: (p) => backend.manifest.permissions.includes(p),
    hasApprovedCapability: () => false,
    ...overrides,
  });

  // 1. Notiz erstellen + Metrik prüfen
  const created = await backend.handleRequest(
    {
      method: 'POST',
      path: '/notes',
      scope: 'space',
      params: {},
      query: {},
      body: { title: 'Spielplan Notiz', content: 'Geheime Taktik-Details' },
    },
    makeCtx()
  );
  assert.equal(created.status, 201);
  const noteId = created.body.note.id;
  assert.ok(metrics.some((m) => m.key === 'note_created'));

  // 2. Read-Only bei ARCHIVED (409) & LOCKED (423) erzwingen
  const archivedRes = await backend.handleRequest(
    { method: 'POST', path: '/notes', scope: 'space', params: {}, query: {}, body: { title: 'Blockiert' } },
    makeCtx({
      isReadOnly: true,
      space: { ...makeCtx().space, status: 'ARCHIVED' },
    })
  );
  assert.equal(archivedRes.status, 409);
  assert.equal(archivedRes.body.code, 'SPACE_ARCHIVED');

  const lockedRes = await backend.handleRequest(
    { method: 'POST', path: '/notes', scope: 'space', params: {}, query: {}, body: { title: 'Blockiert' } },
    makeCtx({
      isReadOnly: true,
      space: { ...makeCtx().space, status: 'LOCKED', lockOwnerNode: 'camp-1' },
      lockInfo: { ownerNode: 'camp-1', expiresAt: null },
    })
  );
  assert.equal(lockedRes.status, 423);
  assert.equal(lockedRes.body.code, 'SPACE_LOCKED');

  // 3. Principal-Grant anlegen
  const grantRes = await backend.handleRequest(
    {
      method: 'POST',
      path: `/notes/${noteId}/grants`,
      scope: 'space',
      params: {},
      query: {},
      body: { grantee: 'space:space-2', permission: 'read' },
    },
    makeCtx()
  );
  assert.equal(grantRes.status, 201);
  assert.equal(grantRes.body.grant.granteePrincipal, 'space:space-2');

  // 4. Globale Suche (⌘K) & Entity-Picker
  const searchHits = await backend.searchEntities('Spielplan', makeCtx());
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].uri, `sideline://templateplugin/note/${noteId}`);

  const pickables = await backend.listPickableEntities({ query: '', limit: 10 }, makeCtx());
  assert.equal(pickables.length, 1);
  assert.equal(pickables[0].kind, 'item');

  // 5. resolveEntities: berechtigter Zugriff + unbefugter Zugriff OHNE Titel-Leak!
  const allowedResolved = await backend.resolveEntities(
    {
      requests: [
        { uri: `sideline://templateplugin/note/${noteId}`, entityType: 'note', id: noteId },
        { uri: 'sideline://templateplugin/preset/latest-note', entityType: 'preset', id: 'latest-note', subjectMode: 'space' },
      ],
    },
    makeCtx()
  );
  assert.equal(allowedResolved[0].accessible, true);
  assert.equal(allowedResolved[0].title, 'Spielplan Notiz');
  assert.equal(allowedResolved[1].accessible, true);
  assert.equal(allowedResolved[1].kind, 'preset');

  const forbiddenResolved = await backend.resolveEntities(
    {
      requests: [{ uri: `sideline://templateplugin/note/${noteId}`, entityType: 'note', id: noteId }],
    },
    makeCtx({
      user: { ...makeCtx().user, uuid: 'foreign-user' },
      activeScope: { type: 'user', id: 'foreign-user' },
      space: null,
      memberSpaces: [],
    })
  );
  assert.equal(forbiddenResolved[0].accessible, false);
  assert.equal(forbiddenResolved[0].unavailableReason, 'FORBIDDEN');
  assert.equal(forbiddenResolved[0].title, 'Geschützter Inhalt');
});

test('src/sdk.d.ts bildet den vollständigen SDK-v3.0-Vertrag ab', async () => {
  const sdkTypes = await fs.readFile(path.join(ROOT_DIR, 'src/sdk.d.ts'), 'utf8');

  assert.match(sdkTypes, /SIDELINE_SDK_VERSION:\s*'3\.0'/);
  assert.match(sdkTypes, /interface SpaceKontext/);
  assert.match(sdkTypes, /interface MemberSpaceSummary/);
  assert.match(sdkTypes, /interface PluginGrantsScope/);
  assert.match(sdkTypes, /interface PluginMetricsScope/);
  assert.match(sdkTypes, /interface PluginEntityDef/);
  assert.match(sdkTypes, /interface ResolvedEntitySummary/);
  assert.match(sdkTypes, /interface PluginEntityEmbedProps/);
  assert.match(sdkTypes, /migrateObjects\(/);
  assert.match(sdkTypes, /copyObjectsToScope\(/);
  assert.match(sdkTypes, /function definierePlugin/);
  assert.match(sdkTypes, /function definiereBackendPlugin/);
});

test('Release-Packaging erzeugt valides USTAR .tar.gz mit plugin.json, dist/client.js & dist/server.js', async () => {
  const { erzeugeTarGzBuffer } = await import(path.join(ROOT_DIR, 'scripts/pack.mjs'));
  const manifestBuf = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'));
  const clientBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'));
  const serverBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/server.js'));

  const gz = erzeugeTarGzBuffer({
    'plugin.json': manifestBuf,
    'dist/client.js': clientBuf,
    'dist/server.js': serverBuf,
  });

  const sha = crypto.createHash('sha256').update(gz).digest('hex');
  assert.match(sha, /^[a-f0-9]{64}$/);
  assert.ok(gz.length < 50 * 1024 * 1024);

  const tar = zlib.gunzipSync(gz);
  const eintraege = [];
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((b) => b === 0)) break;

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = Number.parseInt(
      header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim(),
      8
    );
    const typeflag = String.fromCharCode(header[156]);
    assert.equal(typeflag, '0');
    assert.equal(name.includes('..'), false);
    assert.equal(name.startsWith('/'), false);

    eintraege.push(name);
    offset += Math.ceil(size / 512) * 512;
  }

  assert.deepEqual(eintraege, ['plugin.json', 'dist/client.js', 'dist/server.js']);
});

test('Docs-as-Code-Standard & Workflows sind vollständig umgesetzt', async () => {
  const pflichtDocs = [
    ['docs/01-ueberblick.md', 'ueberblick'],
    ['docs/02-nutzer-dokumentation.md', 'nutzer'],
    ['docs/03-administration.md', 'administration'],
    ['docs/04-entwicklung.md', 'entwicklung'],
  ];

  for (const [relPfad, section] of pflichtDocs) {
    const content = await fs.readFile(path.join(ROOT_DIR, relPfad), 'utf8');
    assert.match(content, /^---\n[\s\S]*?\n---/, `${relPfad} benötigt YAML-Frontmatter`);
    assert.match(content, new RegExp(`section:\\s*${section}\\b`));
    assert.match(content, /pluginId:\s*"templateplugin"/);
    assert.match(content, /category:\s*"dev"/);
  }

  await fs.access(path.join(ROOT_DIR, 'docs/assets/sidelineos-logo.svg'));

  const readme = await fs.readFile(path.join(ROOT_DIR, 'README.md'), 'utf8');
  assert.match(readme, /docs\/assets\/sidelineos-logo\.svg/);
  assert.match(readme, /Transparenzhinweis zur Entwicklung/);
  assert.match(readme, /AGPL-3\.0/);

  const syncWorkflow = await fs.readFile(
    path.join(ROOT_DIR, '.github/workflows/sync-docs.yml'),
    'utf8'
  );
  assert.match(syncWorkflow, /TARGET_REPO:\s*moritztw\/SidelineOS/);
  assert.match(syncWorkflow, /DOC_SLUG:\s*templateplugin/);
  assert.match(syncWorkflow, /DOCS_SYNC_TOKEN/);
  assert.match(syncWorkflow, /rsync -a --delete/);

  const releaseWorkflow = await fs.readFile(
    path.join(ROOT_DIR, '.github/workflows/release.yml'),
    'utf8'
  );
  assert.match(releaseWorkflow, /build-release\/\*\.tar\.gz/);
  assert.match(releaseWorkflow, /build-release\/plugin\.json/);

  const pkg = JSON.parse(await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.peerDependencies?.['@sidelineos/plugin-sdk'], undefined);
  assert.equal(pkg.dependencies?.['@sidelineos/plugin-sdk'], undefined);
});
