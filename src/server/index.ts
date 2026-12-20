import crypto from 'node:crypto';
import type {
  EntityHookKontext,
  GrantPermission,
  PickableEntityItem,
  PluginBackendAnfrage,
  PluginBackendAntwort,
  PluginBackendKontext,
  PluginManifest,
  PluginSearchResultItem,
  PrincipalRef,
  ResolveEntityRequestItem,
  ResolvedEntitySummary,
  SidelineBackendPlugin,
} from '@sidelineos/plugin-sdk';
import manifestJson from '../../plugin.json';
import { TEMPLATE_MIGRATIONS } from './migrations';

interface NoteRow {
  id: string;
  scope_type: 'user' | 'space';
  scope_id: string;
  title: string;
  content: string;
  created_by: string;
  updated_at: string;
  created_at: string;
}

const PRINCIPAL_REGEX =
  /^(user:[a-zA-Z0-9._-]+|space:[a-zA-Z0-9._-]+|space-role:[a-zA-Z0-9._-]+:(SPACE_ADMIN|STAFF|MEMBER|GUEST))$/;
const VALID_GRANT_PERMISSIONS = new Set<GrantPermission>(['read', 'comment', 'write']);

function buildNoteUri(pluginId: string, noteId: string): string {
  return `sideline://${pluginId}/note/${noteId}`;
}

function readOnlyAntwort(ctx: PluginBackendKontext): PluginBackendAntwort {
  if (ctx.space?.status === 'LOCKED') {
    return {
      status: 423,
      body: {
        fehler: 'Dieser Bereich ist vorübergehend gesperrt (Lesemodus).',
        code: 'SPACE_LOCKED',
        lockOwnerNode: ctx.lockInfo?.ownerNode ?? ctx.space.lockOwnerNode ?? null,
        lockExpiresAt: ctx.lockInfo?.expiresAt ?? ctx.space.lockExpiresAt ?? null,
      },
    };
  }
  if (ctx.space?.status === 'ARCHIVED') {
    return {
      status: 409,
      body: {
        fehler: 'Dieser Bereich ist archiviert und schreibgeschützt.',
        code: 'SPACE_ARCHIVED',
      },
    };
  }
  return {
    status: 403,
    body: {
      fehler: 'Keine Schreibberechtigung im aktuellen Bereich.',
      code: 'READ_ONLY',
    },
  };
}

function darfSchreiben(ctx: PluginBackendKontext): boolean {
  if (ctx.isReadOnly) return false;
  if (ctx.activeScope.type === 'user') return true;
  return (
    ctx.effectiveRole === 'SPACE_ADMIN' ||
    ctx.effectiveRole === 'STAFF' ||
    ctx.effectiveRole === 'MEMBER'
  );
}

function darfVerwalten(row: NoteRow, ctx: PluginBackendKontext): boolean {
  if (row.created_by === ctx.user.uuid) return true;
  if (row.scope_type === 'space' && ctx.space?.id === row.scope_id) {
    return ctx.effectiveRole === 'SPACE_ADMIN' || ctx.effectiveRole === 'STAFF';
  }
  return false;
}

async function hatLeserechtFuerNotiz(
  row: NoteRow,
  ctx: Pick<EntityHookKontext, 'user' | 'space' | 'memberSpaces' | 'grants'>
): Promise<boolean> {
  if (row.scope_type === 'user' && row.scope_id === ctx.user.uuid) {
    return true;
  }
  if (row.scope_type === 'space') {
    if (ctx.space?.id === row.scope_id) return true;
    if (ctx.memberSpaces.some((s) => s.spaceId === row.scope_id)) return true;
  }
  if (ctx.grants) {
    return ctx.grants.canCurrentUserAccess('note', row.id, 'read');
  }
  return false;
}

async function emitMetricSafe(
  ctx: PluginBackendKontext,
  metricKey: string,
  amount = 1
): Promise<void> {
  if (!ctx.metrics) return;
  try {
    await ctx.metrics.increment(metricKey, amount);
  } catch {
    // Metriken dürfen fachliche Aktionen niemals blockieren
  }
}

function formatNoteDto(row: NoteRow, pluginId: string, accessMode: 'owner' | 'shared') {
  return {
    id: row.id,
    uri: buildNoteUri(pluginId, row.id),
    scopeType: row.scope_type,
    scopeId: row.scope_id,
    title: row.title,
    content: row.content,
    createdBy: row.created_by,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    accessMode,
  };
}

function toResolvedNoteSummary(
  row: NoteRow,
  pluginId: string,
  uriOverride?: string,
  kind: 'item' | 'preset' = 'item',
  badge?: string
): ResolvedEntitySummary {
  const preview =
    row.content.length > 140 ? `${row.content.slice(0, 137).trimEnd()}...` : row.content;
  return {
    uri: uriOverride ?? buildNoteUri(pluginId, row.id),
    pluginId,
    entityType: kind === 'preset' ? 'preset' : 'note',
    id: kind === 'preset' ? 'latest-note' : row.id,
    kind,
    accessible: true,
    title: row.title,
    subtitle: preview || (row.scope_type === 'user' ? 'Persönlicher Bereich' : 'Bereichs-Notiz'),
    badge: badge ?? (row.scope_type === 'user' ? 'Persönlich' : 'Bereich'),
    icon: kind === 'preset' ? 'sparkles' : 'file-text',
    routeSegment: `items/${row.id}`,
    supportedModes: kind === 'preset' ? ['card', 'embed'] : ['chip', 'card', 'embed'],
    summaryFields: [
      { label: 'Scope', value: row.scope_type === 'user' ? 'Mein Bereich' : 'Space' },
      { label: 'Aktualisiert', value: String(row.updated_at).slice(0, 10) },
    ],
    updatedAt: row.updated_at,
  };
}

async function handleRequest(
  req: PluginBackendAnfrage,
  ctx: PluginBackendKontext
): Promise<PluginBackendAntwort> {
  const cleanPath = req.path.replace(/\/+$/, '') || '/';

  // 1. Laufzeit-Status des aktuellen Scopes
  if (req.method === 'GET' && cleanPath === '/status') {
    const countRes = await ctx.db.query<{ count: string | number }>(
      `SELECT COUNT(*)::int AS count FROM notes WHERE scope_type = $1 AND scope_id = $2`,
      [ctx.activeScope.type, ctx.activeScope.id]
    );
    const noteCount = Number(countRes.rows[0]?.count ?? 0);

    return {
      status: 200,
      body: {
        pluginId: ctx.pluginId,
        version: ctx.manifest.version,
        activeScope: ctx.activeScope,
        space: ctx.space
          ? { id: ctx.space.id, name: ctx.space.name, kind: ctx.space.kind, status: ctx.space.status }
          : null,
        effectiveRole: ctx.effectiveRole,
        userTags: ctx.userTags,
        isReadOnly: ctx.isReadOnly,
        lockInfo: ctx.lockInfo,
        memberSpaceCount: ctx.memberSpaces.length,
        noteCount,
      },
    };
  }

  // 2. Eigene + über Principal-Grants freigegebene Notizen auflisten
  if (req.method === 'GET' && cleanPath === '/notes') {
    const ownRes = await ctx.db.query<NoteRow>(
      `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
       FROM notes
       WHERE scope_type = $1 AND scope_id = $2
       ORDER BY updated_at DESC
       LIMIT 100`,
      [ctx.activeScope.type, ctx.activeScope.id]
    );

    const ownIds = new Set(ownRes.rows.map((r) => r.id));
    const notes = ownRes.rows.map((row) => formatNoteDto(row, ctx.pluginId, 'owner'));

    if (ctx.grants) {
      const grants = await ctx.grants.listAccessibleForCurrentUser('note');
      const sharedIds = Array.from(
        new Set(grants.map((g) => g.resourceId).filter((id) => !ownIds.has(id)))
      );
      if (sharedIds.length > 0) {
        const sharedRes = await ctx.db.query<NoteRow>(
          `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
           FROM notes
           WHERE id = ANY($1::text[])
           ORDER BY updated_at DESC
           LIMIT 50`,
          [sharedIds]
        );
        for (const row of sharedRes.rows) {
          notes.push(formatNoteDto(row, ctx.pluginId, 'shared'));
        }
      }
    }

    return { status: 200, body: { notes } };
  }

  // 3. Neue Notiz anlegen (inkl. Read-Only-, Rollen- & Metrik-Referenz)
  if (req.method === 'POST' && cleanPath === '/notes') {
    if (!darfSchreiben(ctx)) {
      return readOnlyAntwort(ctx);
    }

    const payload = (req.body ?? {}) as { title?: unknown; content?: unknown };
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const content = typeof payload.content === 'string' ? payload.content.trim() : '';

    if (!title || title.length > 160) {
      return {
        status: 400,
        body: { fehler: 'Ein Titel (1–160 Zeichen) ist erforderlich.' },
      };
    }
    if (content.length > 4000) {
      return {
        status: 400,
        body: { fehler: 'Der Inhalt darf maximal 4000 Zeichen lang sein.' },
      };
    }

    const id = `note_${crypto.randomUUID().slice(0, 12)}`;
    const inserted = await ctx.db.query<NoteRow>(
      `INSERT INTO notes (id, scope_type, scope_id, title, content, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, scope_type, scope_id, title, content, created_by, updated_at, created_at`,
      [id, ctx.activeScope.type, ctx.activeScope.id, title, content, ctx.user.uuid]
    );

    await emitMetricSafe(ctx, 'note_created');

    const row = inserted.rows[0];
    return {
      status: 201,
      body: { note: formatNoteDto(row, ctx.pluginId, 'owner') },
    };
  }

  // 4. Einzelne Notiz löschen
  const deleteMatch = cleanPath.match(/^\/notes\/([a-zA-Z0-9._-]+)$/);
  if (req.method === 'DELETE' && deleteMatch?.[1]) {
    if (!darfSchreiben(ctx)) {
      return readOnlyAntwort(ctx);
    }
    const noteId = deleteMatch[1];
    const existing = await ctx.db.query<NoteRow>(
      `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
       FROM notes
       WHERE id = $1 AND scope_type = $2 AND scope_id = $3`,
      [noteId, ctx.activeScope.type, ctx.activeScope.id]
    );
    const row = existing.rows[0];
    if (!row) {
      return { status: 404, body: { fehler: 'Notiz nicht gefunden.' } };
    }
    if (!darfVerwalten(row, ctx)) {
      return { status: 403, body: { fehler: 'Nur Ersteller oder Bereichs-Admins dürfen löschen.' } };
    }

    await ctx.db.query(`DELETE FROM notes WHERE id = $1`, [noteId]);
    await emitMetricSafe(ctx, 'note_deleted');
    return { status: 200, body: { deleted: true, id: noteId } };
  }

  // 5. Principal-Grants verwalten (ctx.grants Referenz-Implementierung)
  const grantMatch = cleanPath.match(/^\/notes\/([a-zA-Z0-9._-]+)\/grants$/);
  if (grantMatch?.[1]) {
    if (!ctx.grants) {
      return { status: 501, body: { fehler: 'Freigaben (grants:manage) sind nicht aktiviert.' } };
    }
    const noteId = grantMatch[1];
    const existing = await ctx.db.query<NoteRow>(
      `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
       FROM notes
       WHERE id = $1 AND scope_type = $2 AND scope_id = $3`,
      [noteId, ctx.activeScope.type, ctx.activeScope.id]
    );
    const row = existing.rows[0];
    if (!row) {
      return { status: 404, body: { fehler: 'Notiz nicht gefunden.' } };
    }

    if (req.method === 'GET') {
      const grants = await ctx.grants.listForResource('note', noteId);
      return { status: 200, body: { grants } };
    }

    if (!darfSchreiben(ctx)) {
      return readOnlyAntwort(ctx);
    }
    if (!darfVerwalten(row, ctx)) {
      return { status: 403, body: { fehler: 'Keine Berechtigung zum Verwalten von Freigaben.' } };
    }

    const payload = (req.body ?? {}) as { grantee?: unknown; permission?: unknown };
    const grantee = typeof payload.grantee === 'string' ? payload.grantee.trim() : '';
    if (!PRINCIPAL_REGEX.test(grantee)) {
      return {
        status: 400,
        body: { fehler: 'Ungültiges Ziel (erwartet: user:<id>, space:<id> oder space-role:<id>:<rolle>).' },
      };
    }

    if (req.method === 'POST') {
      const permRaw = typeof payload.permission === 'string' ? payload.permission : 'read';
      const permission: GrantPermission = VALID_GRANT_PERMISSIONS.has(permRaw as GrantPermission)
        ? (permRaw as GrantPermission)
        : 'read';
      const grant = await ctx.grants.grant({
        resourceType: 'note',
        resourceId: noteId,
        grantee: grantee as PrincipalRef,
        permission,
      });
      await emitMetricSafe(ctx, 'note_grant_created');
      return { status: 201, body: { grant } };
    }

    if (req.method === 'DELETE') {
      const revoked = await ctx.grants.revoke({
        resourceType: 'note',
        resourceId: noteId,
        grantee: grantee as PrincipalRef,
      });
      return { status: 200, body: { revoked } };
    }
  }

  return { status: 404, body: { fehler: 'Route nicht gefunden.' } };
}

/** Globale Core-Suche (⌘K, 800 ms Timeout, max. 10 Treffer). */
async function searchEntities(
  query: string,
  ctx: Parameters<NonNullable<SidelineBackendPlugin['searchEntities']>>[1]
): Promise<readonly PluginSearchResultItem[]> {
  const term = query.trim();
  if (term.length < 2) return [];

  const spaceIds = ctx.memberSpaces.map((s) => s.spaceId);
  const pattern = `%${term}%`;

  const res = await ctx.db.query<NoteRow>(
    `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
     FROM notes
     WHERE (
       (scope_type = 'user' AND scope_id = $1)
       OR (scope_type = 'space' AND scope_id = ANY($2::text[]))
     )
     AND (title ILIKE $3 OR content ILIKE $3)
     ORDER BY updated_at DESC
     LIMIT 10`,
    [ctx.user.uuid, spaceIds, pattern]
  );

  return res.rows.map((row) => ({
    id: row.id,
    entityType: 'note',
    title: row.title,
    subtitle: row.content.slice(0, 90) || undefined,
    uri: buildNoteUri(ctx.pluginId, row.id),
    spaceId: row.scope_type === 'space' ? row.scope_id : null,
    badge: row.scope_type === 'user' ? 'Persönlich' : 'Notiz',
  }));
}

/** Globaler Core-Entity-Picker (`GET /api/v3/entities/pick`). */
async function listPickableEntities(
  params: { query: string; entityType?: string; limit: number },
  ctx: EntityHookKontext
): Promise<readonly PickableEntityItem[]> {
  if (params.entityType && params.entityType !== 'note') {
    return [];
  }

  const limit = Math.max(1, Math.min(25, params.limit || 10));
  const term = params.query.trim();
  const res = term
    ? await ctx.db.query<NoteRow>(
        `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
         FROM notes
         WHERE scope_type = $1 AND scope_id = $2
           AND (title ILIKE $3 OR content ILIKE $3)
         ORDER BY updated_at DESC
         LIMIT $4`,
        [ctx.activeScope.type, ctx.activeScope.id, `%${term}%`, limit]
      )
    : await ctx.db.query<NoteRow>(
        `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
         FROM notes
         WHERE scope_type = $1 AND scope_id = $2
         ORDER BY updated_at DESC
         LIMIT $3`,
        [ctx.activeScope.type, ctx.activeScope.id, limit]
      );

  return res.rows.map((row) => ({
    uri: buildNoteUri(ctx.pluginId, row.id),
    pluginId: ctx.pluginId,
    entityType: 'note',
    id: row.id,
    kind: 'item',
    title: row.title,
    subtitle: row.content.slice(0, 80) || undefined,
    badge: row.scope_type === 'user' ? 'Persönlich' : 'Bereich',
    icon: 'file-text',
    updatedAt: row.updated_at,
    spaceId: row.scope_type === 'space' ? row.scope_id : null,
  }));
}

/** Batch-Auflösung für Web-UI, Mobile & Startseiten-Pins (`POST /api/v3/entities/resolve`). */
async function resolveEntities(
  params: { requests: readonly ResolveEntityRequestItem[] },
  ctx: EntityHookKontext
): Promise<readonly ResolvedEntitySummary[]> {
  const results: ResolvedEntitySummary[] = [];

  for (const req of params.requests.slice(0, 50)) {
    // Dynamisches Preset: sideline://templateplugin/preset/latest-note
    if (req.entityType === 'preset' && req.id === 'latest-note') {
      const subjectMode = req.subjectMode ?? (ctx.space ? 'space' : 'viewer');
      let res: { rows: NoteRow[] };

      if (subjectMode === 'viewer') {
        res = await ctx.db.query<NoteRow>(
          `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
           FROM notes
           WHERE (scope_type = 'user' AND scope_id = $1)
              OR (scope_type = 'space' AND scope_id = $2 AND created_by = $1)
           ORDER BY updated_at DESC
           LIMIT 1`,
          [ctx.user.uuid, ctx.space?.id ?? '']
        );
      } else if ((subjectMode === 'member' || subjectMode === 'pin_creator') && req.subjectUserUuid) {
        res = await ctx.db.query<NoteRow>(
          `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
           FROM notes
           WHERE scope_type = $1 AND scope_id = $2 AND created_by = $3
           ORDER BY updated_at DESC
           LIMIT 1`,
          [ctx.activeScope.type, ctx.activeScope.id, req.subjectUserUuid]
        );
      } else {
        res = await ctx.db.query<NoteRow>(
          `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
           FROM notes
           WHERE scope_type = $1 AND scope_id = $2
           ORDER BY updated_at DESC
           LIMIT 1`,
          [ctx.activeScope.type, ctx.activeScope.id]
        );
      }

      const row = res.rows[0];
      if (!row) {
        results.push({
          uri: req.uri,
          pluginId: ctx.pluginId,
          entityType: 'preset',
          id: 'latest-note',
          kind: 'preset',
          accessible: true,
          title: 'Noch keine Notiz vorhanden',
          subtitle: 'Erstelle eine erste Notiz im Bereich „Notizen“.',
          badge: 'Preset',
          icon: 'sparkles',
          routeSegment: 'items',
          supportedModes: ['card', 'embed'],
        });
        continue;
      }

      const allowed = await hatLeserechtFuerNotiz(row, ctx);
      if (!allowed) {
        results.push({
          uri: req.uri,
          pluginId: ctx.pluginId,
          entityType: 'preset',
          id: 'latest-note',
          kind: 'preset',
          accessible: false,
          title: 'Geschützter Inhalt',
          unavailableReason: 'FORBIDDEN',
        });
        continue;
      }

      results.push(toResolvedNoteSummary(row, ctx.pluginId, req.uri, 'preset', 'Neueste Notiz'));
      continue;
    }

    // Konkretes Item: sideline://templateplugin/note/<id>
    if (req.entityType === 'note') {
      const res = await ctx.db.query<NoteRow>(
        `SELECT id, scope_type, scope_id, title, content, created_by, updated_at, created_at
         FROM notes
         WHERE id = $1`,
        [req.id]
      );
      const row = res.rows[0];
      if (!row) {
        results.push({
          uri: req.uri,
          pluginId: ctx.pluginId,
          entityType: 'note',
          id: req.id,
          kind: 'item',
          accessible: false,
          title: 'Eintrag nicht gefunden',
          unavailableReason: 'NOT_FOUND',
        });
        continue;
      }

      const allowed = await hatLeserechtFuerNotiz(row, ctx);
      if (!allowed) {
        results.push({
          uri: req.uri,
          pluginId: ctx.pluginId,
          entityType: 'note',
          id: req.id,
          kind: 'item',
          accessible: false,
          title: 'Geschützter Inhalt',
          unavailableReason: 'FORBIDDEN',
        });
        continue;
      }

      results.push(toResolvedNoteSummary(row, ctx.pluginId, req.uri, 'item'));
      continue;
    }

    results.push({
      uri: req.uri,
      pluginId: ctx.pluginId,
      entityType: req.entityType,
      id: req.id,
      kind: 'item',
      accessible: false,
      title: 'Unbekannter Typ',
      unavailableReason: 'NOT_FOUND',
    });
  }

  return results;
}

/**
 * Zero-Runtime-SDK-Export: `dist/server.js` hat keinerlei Laufzeit-Import von `@sidelineos/plugin-sdk`
 * und läuft autark in Node.js 22 aus dem isolierten `PLUGIN_DATA_DIR` des Cores.
 */
export const backendPlugin: SidelineBackendPlugin = {
  manifest: manifestJson as unknown as PluginManifest,
  migrations: TEMPLATE_MIGRATIONS,
  handleRequest,
  searchEntities,
  listPickableEntities,
  resolveEntities,
};

export default backendPlugin;
