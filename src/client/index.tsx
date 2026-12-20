import { useCallback, useEffect, useState } from 'react';
import {
  definierePlugin,
  type PluginAnsichtProps,
  type PluginEntityEmbedProps,
  type PluginManifest,
  type ResourceGrantRecord,
  type UnterstuetzteSprache,
} from '@sidelineos/plugin-sdk';
import manifestJson from '../../plugin.json';

interface NoteItem {
  id: string;
  uri: string;
  scopeType: 'user' | 'space';
  scopeId: string;
  title: string;
  content: string;
  createdBy: string;
  updatedAt: string;
  createdAt: string;
  accessMode: 'owner' | 'shared';
}

const TEXTE = {
  de: {
    heading: 'Template-Referenz',
    subtitle: 'Referenz-Arbeitsbereich für Spaces, Freigaben, Entitäten und Lesemodus.',
    scopeLabel: 'Aktiver Bereich',
    personalScope: 'Mein Bereich',
    roleLabel: 'Effektive Rolle',
    tagsLabel: 'Tags',
    spacesLabel: 'Eigene Bereiche',
    versionLabel: 'Version',
    readOnlyArchived: 'Archivierter Bereich · Schreibgeschützt',
    readOnlyLocked: 'Bereich gesperrt · Schreibgeschützt',
    readOnlyGuest: 'Gast-Ansicht · Schreibgeschützt',
    openNotes: 'Notizen öffnen',
    backOverview: 'Zur Übersicht',
    notesTitle: 'Notizen',
    notesHint: 'Referenz für mandantensicheres CRUD, Principal-Freigaben und universelle Anhänge.',
    newNoteTitle: 'Neue Notiz anlegen',
    titlePlaceholder: 'Titel der Notiz',
    contentPlaceholder: 'Optionale Beschreibung …',
    createBtn: 'Speichern',
    creatingBtn: 'Speichert …',
    loading: 'Lade Einträge …',
    empty: 'Noch keine Notizen in diesem Bereich.',
    sharedBadge: 'Geteilt',
    ownBadge: 'Eigener Eintrag',
    deleteBtn: 'Löschen',
    confirmDelete: 'Wirklich löschen?',
    cancelBtn: 'Abbrechen',
    shareHeading: 'Freigaben (Principal-Grants)',
    shareSelectSpace: 'Bereich zum Teilen wählen …',
    shareBtn: 'Lesend freigeben',
    revokeBtn: 'Widerrufen',
    noGrants: 'Noch keine Freigaben eingerichtet.',
    attachmentsTitle: 'Verknüpfte Anhänge',
    addAttachment: 'Anhang hinzufügen',
    openFull: 'Öffnen',
    none: '—',
  },
  en: {
    heading: 'Template Reference',
    subtitle: 'Reference workspace for spaces, principal grants, entities, and read-only mode.',
    scopeLabel: 'Active scope',
    personalScope: 'My Space',
    roleLabel: 'Effective role',
    tagsLabel: 'Tags',
    spacesLabel: 'Member spaces',
    versionLabel: 'Version',
    readOnlyArchived: 'Archived space · Read-only',
    readOnlyLocked: 'Space locked · Read-only',
    readOnlyGuest: 'Guest view · Read-only',
    openNotes: 'Open notes',
    backOverview: 'Back to overview',
    notesTitle: 'Notes',
    notesHint: 'Reference for scope-isolated CRUD, principal grants, and universal attachments.',
    newNoteTitle: 'Create note',
    titlePlaceholder: 'Note title',
    contentPlaceholder: 'Optional description …',
    createBtn: 'Save',
    creatingBtn: 'Saving …',
    loading: 'Loading entries …',
    empty: 'No notes in this scope yet.',
    sharedBadge: 'Shared',
    ownBadge: 'Owned',
    deleteBtn: 'Delete',
    confirmDelete: 'Confirm delete?',
    cancelBtn: 'Cancel',
    shareHeading: 'Shares (Principal Grants)',
    shareSelectSpace: 'Select space to share with …',
    shareBtn: 'Share read-only',
    revokeBtn: 'Revoke',
    noGrants: 'No active shares yet.',
    attachmentsTitle: 'Linked attachments',
    addAttachment: 'Add attachment',
    openFull: 'Open',
    none: '—',
  },
} as const;

type TextKey = keyof (typeof TEXTE)['de'];

function t(locale: UnterstuetzteSprache, key: TextKey): string {
  return TEXTE[locale === 'en' ? 'en' : 'de'][key];
}

function getReadOnlyLabel(ctx: PluginAnsichtProps['ctx']): string {
  if (ctx.space?.status === 'LOCKED') {
    const owner = ctx.lockInfo?.ownerNode ?? ctx.space.lockOwnerNode;
    return owner ? `${t(ctx.locale, 'readOnlyLocked')} (${owner})` : t(ctx.locale, 'readOnlyLocked');
  }
  if (ctx.space?.status === 'ARCHIVED') {
    return t(ctx.locale, 'readOnlyArchived');
  }
  return t(ctx.locale, 'readOnlyGuest');
}

function TemplateNotesView({ ctx, initialNoteId }: PluginAnsichtProps & { initialNoteId?: string }) {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialNoteId ?? null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [grants, setGrants] = useState<ResourceGrantRecord[]>([]);
  const [selectedGrantee, setSelectedGrantee] = useState('');

  const loadNotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ctx.apiFetch('/notes');
      const data = (await res.json()) as { notes?: NoteItem[]; fehler?: string };
      if (!res.ok) {
        setError(data.fehler ?? `HTTP ${res.status}`);
        return;
      }
      const list = Array.isArray(data.notes) ? data.notes : [];
      setNotes(list);
      setSelectedId((prev) => {
        if (prev && list.some((n) => n.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [ctx]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes, ctx.activeScope.type, ctx.activeScope.id]);

  const selectedNote = notes.find((n) => n.id === selectedId) ?? null;

  const loadGrants = useCallback(
    async (noteId: string) => {
      try {
        const res = await ctx.apiFetch(`/notes/${encodeURIComponent(noteId)}/grants`);
        if (!res.ok) {
          setGrants([]);
          return;
        }
        const data = (await res.json()) as { grants?: ResourceGrantRecord[] };
        setGrants(Array.isArray(data.grants) ? data.grants : []);
      } catch {
        setGrants([]);
      }
    },
    [ctx]
  );

  useEffect(() => {
    if (selectedNote && selectedNote.accessMode === 'owner') {
      void loadGrants(selectedNote.id);
    } else {
      setGrants([]);
    }
  }, [selectedNote, loadGrants]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (ctx.isReadOnly || !title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await ctx.apiFetch('/notes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), content: content.trim() }),
      });
      const data = (await res.json()) as { note?: NoteItem; fehler?: string };
      if (!res.ok) {
        setError(data.fehler ?? `HTTP ${res.status}`);
        return;
      }
      setTitle('');
      setContent('');
      if (data.note) {
        setNotes((prev) => [data.note!, ...prev]);
        setSelectedId(data.note.id);
      } else {
        await loadNotes();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(noteId: string) {
    if (ctx.isReadOnly) return;
    setError(null);
    try {
      const res = await ctx.apiFetch(`/notes/${encodeURIComponent(noteId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { fehler?: string };
        setError(data.fehler ?? `HTTP ${res.status}`);
        return;
      }
      setPendingDeleteId(null);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      if (selectedId === noteId) setSelectedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleGrantAdd() {
    if (!selectedNote || !selectedGrantee || ctx.isReadOnly) return;
    setError(null);
    try {
      const res = await ctx.apiFetch(`/notes/${encodeURIComponent(selectedNote.id)}/grants`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ grantee: selectedGrantee, permission: 'read' }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { fehler?: string };
        setError(data.fehler ?? `HTTP ${res.status}`);
        return;
      }
      setSelectedGrantee('');
      await loadGrants(selectedNote.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleGrantRevoke(grantee: string) {
    if (!selectedNote || ctx.isReadOnly) return;
    setError(null);
    try {
      const res = await ctx.apiFetch(`/notes/${encodeURIComponent(selectedNote.id)}/grants`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ grantee }),
      });
      if (res.ok) {
        await loadGrants(selectedNote.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const shareableSpaces = ctx.memberSpaces.filter((s) => s.spaceId !== ctx.space?.id);

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-sl-heading">
            {t(ctx.locale, 'notesTitle')}
          </h1>
          <p className="text-sm text-sl-muted">{t(ctx.locale, 'notesHint')}</p>
        </div>
        <button
          type="button"
          className="sl-btn-secondary"
          onClick={() => ctx.navigateToView('')}
        >
          {t(ctx.locale, 'backOverview')}
        </button>
      </div>

      <hr className="border-sl-border" />

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-sl-border bg-sl-surface-2 px-4 py-3 text-sm text-sl-danger-text"
        >
          {error}
        </div>
      )}

      {!ctx.isReadOnly && (
        <form onSubmit={handleCreate} className="sl-panel p-5 space-y-3">
          <h2 className="text-sm font-semibold text-sl-heading">
            {t(ctx.locale, 'newNoteTitle')}
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t(ctx.locale, 'titlePlaceholder')}
              maxLength={160}
              required
              className="sl-input w-full"
            />
            <input
              type="text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t(ctx.locale, 'contentPlaceholder')}
              maxLength={4000}
              className="sl-input w-full"
            />
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={saving || !title.trim()} className="sl-btn-primary">
              {saving ? t(ctx.locale, 'creatingBtn') : t(ctx.locale, 'createBtn')}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-2">
          {loading ? (
            <div className="sl-card p-4 text-sm text-sl-muted">{t(ctx.locale, 'loading')}</div>
          ) : notes.length === 0 ? (
            <div className="sl-card p-4 text-sm text-sl-muted">{t(ctx.locale, 'empty')}</div>
          ) : (
            notes.map((note) => {
              const isSelected = note.id === selectedNote?.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => setSelectedId(note.id)}
                  className={`sl-card-interactive w-full text-left p-4 space-y-1 ${
                    isSelected ? 'border-sl-border-strong bg-sl-active' : 'bg-sl-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sl-heading truncate">{note.title}</span>
                    <span className="rounded border border-sl-border bg-sl-surface-2 px-2 py-0.5 font-mono text-xs text-sl-muted">
                      {note.accessMode === 'shared'
                        ? t(ctx.locale, 'sharedBadge')
                        : t(ctx.locale, 'ownBadge')}
                    </span>
                  </div>
                  {note.content && (
                    <p className="text-xs text-sl-muted line-clamp-2">{note.content}</p>
                  )}
                  <p className="font-mono tabular-nums text-xs text-sl-subtle">
                    {note.updatedAt.slice(0, 10)}
                  </p>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7 space-y-4">
          {selectedNote && (
            <article className="sl-panel p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-sl-heading">{selectedNote.title}</h2>
                  <p className="font-mono tabular-nums text-xs text-sl-muted">{selectedNote.uri}</p>
                </div>

                {!ctx.isReadOnly && selectedNote.accessMode === 'owner' && (
                  <div className="flex items-center gap-2">
                    {pendingDeleteId === selectedNote.id ? (
                      <>
                        <button
                          type="button"
                          className="sl-btn-primary"
                          onClick={() => void handleDelete(selectedNote.id)}
                        >
                          {t(ctx.locale, 'confirmDelete')}
                        </button>
                        <button
                          type="button"
                          className="sl-btn-ghost"
                          onClick={() => setPendingDeleteId(null)}
                        >
                          {t(ctx.locale, 'cancelBtn')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="sl-btn-ghost"
                        onClick={() => setPendingDeleteId(selectedNote.id)}
                      >
                        {t(ctx.locale, 'deleteBtn')}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {selectedNote.content && (
                <p className="text-sm text-sl-text whitespace-pre-wrap">{selectedNote.content}</p>
              )}

              {selectedNote.accessMode === 'owner' && (
                <div className="border-t border-sl-border pt-4 space-y-3">
                  <h3 className="text-sm font-semibold text-sl-heading">
                    {t(ctx.locale, 'shareHeading')}
                  </h3>
                  {!ctx.isReadOnly && shareableSpaces.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={selectedGrantee}
                        onChange={(e) => setSelectedGrantee(e.target.value)}
                        className="sl-input flex-1 min-w-[200px]"
                      >
                        <option value="">{t(ctx.locale, 'shareSelectSpace')}</option>
                        {shareableSpaces.map((s) => (
                          <option key={s.spaceId} value={`space:${s.spaceId}`}>
                            {s.name} ({s.kind})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedGrantee}
                        onClick={() => void handleGrantAdd()}
                        className="sl-btn-secondary"
                      >
                        {t(ctx.locale, 'shareBtn')}
                      </button>
                    </div>
                  )}

                  {grants.length === 0 ? (
                    <p className="text-xs text-sl-muted">{t(ctx.locale, 'noGrants')}</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {grants.map((grant) => (
                        <li
                          key={grant.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-sl-border bg-sl-canvas px-3 py-2 text-xs"
                        >
                          <span className="font-mono text-sl-text">
                            {grant.granteePrincipal} · {grant.permission}
                          </span>
                          {!ctx.isReadOnly && (
                            <button
                              type="button"
                              className="sl-btn-ghost text-xs"
                              onClick={() => void handleGrantRevoke(grant.granteePrincipal)}
                            >
                              {t(ctx.locale, 'revokeBtn')}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {ctx.renderEntityAttachments && (
                <div className="border-t border-sl-border pt-4">
                  {ctx.renderEntityAttachments({
                    sourceUri: selectedNote.uri,
                    spaceId: ctx.space?.id ?? null,
                    title: t(ctx.locale, 'attachmentsTitle'),
                    addButtonLabel: t(ctx.locale, 'addAttachment'),
                    allowedKinds: ['item'],
                    editable: !ctx.isReadOnly && selectedNote.accessMode === 'owner',
                  })}
                </div>
              )}
            </article>
          )}
        </div>
      </div>
    </div>
  );
}

function TemplateMainView({ ctx }: PluginAnsichtProps) {
  const activeView = ctx.activeView.replace(/^\/+/, '');
  if (activeView === 'items' || activeView.startsWith('items/')) {
    const initialNoteId = activeView.startsWith('items/')
      ? activeView.slice('items/'.length)
      : undefined;
    return <TemplateNotesView ctx={ctx} initialNoteId={initialNoteId} />;
  }

  const scopeAnzeige =
    ctx.activeScope.type === 'user'
      ? t(ctx.locale, 'personalScope')
      : ctx.spaceBreadcrumbs.length > 0
        ? ctx.spaceBreadcrumbs.map((b) => b.name).join(' › ')
        : ctx.space?.name ?? t(ctx.locale, 'none');

  const tagsAnzeige = ctx.userTags.length > 0 ? ctx.userTags.join(', ') : t(ctx.locale, 'none');

  return (
    <section className="w-full space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-sl-heading">
            {t(ctx.locale, 'heading')}
          </h1>
          <p className="text-sm text-sl-muted">{t(ctx.locale, 'subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ctx.isReadOnly && (
            <span className="rounded-md border border-sl-border bg-sl-surface-2 px-2.5 py-1 font-mono text-xs text-sl-warning-text">
              {getReadOnlyLabel(ctx)}
            </span>
          )}
          <button
            type="button"
            className="sl-btn-primary"
            onClick={() => ctx.navigateToView('items')}
          >
            {t(ctx.locale, 'openNotes')}
          </button>
        </div>
      </header>

      <hr className="border-sl-border" />

      <div className="sl-panel p-5">
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2.5">
            <dt className="text-xs text-sl-muted">{t(ctx.locale, 'scopeLabel')}</dt>
            <dd className="font-medium text-sl-text">{scopeAnzeige}</dd>
          </div>
          <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2.5">
            <dt className="text-xs text-sl-muted">{t(ctx.locale, 'roleLabel')}</dt>
            <dd className="font-mono text-sl-text">
              {ctx.effectiveRole ?? t(ctx.locale, 'none')}
            </dd>
          </div>
          <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2.5">
            <dt className="text-xs text-sl-muted">{t(ctx.locale, 'tagsLabel')}</dt>
            <dd className="font-medium text-sl-text">{tagsAnzeige}</dd>
          </div>
          <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2.5">
            <dt className="text-xs text-sl-muted">{t(ctx.locale, 'spacesLabel')}</dt>
            <dd className="font-mono tabular-nums text-sl-text">{ctx.memberSpaces.length}</dd>
          </div>
          <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2.5">
            <dt className="text-xs text-sl-muted">{t(ctx.locale, 'versionLabel')}</dt>
            <dd className="font-mono tabular-nums text-sl-text">v{manifestJson.version}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

/** Säule-1-Komponente: rendert konkrete Notizen (`item`) und das Preset `latest-note` (`preset`). */
function TemplateEntityEmbed({
  uri,
  mode,
  resolved,
  ctx,
  onOpenFull,
}: PluginEntityEmbedProps) {
  const title = resolved?.title ?? uri;
  const subtitle = resolved?.subtitle;
  const open = () => {
    if (onOpenFull) {
      onOpenFull();
      return;
    }
    ctx.navigateToUri?.(uri);
  };

  if (mode === 'chip') {
    return (
      <button
        type="button"
        onClick={open}
        className="inline-flex items-center gap-1.5 rounded-md border border-sl-border bg-sl-surface-2 px-2.5 py-1 text-xs font-medium text-sl-text hover:bg-sl-hover"
      >
        <span className="truncate max-w-[220px]">{title}</span>
      </button>
    );
  }

  return (
    <div className="sl-card p-4 space-y-2 w-full">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold text-sl-heading truncate">{title}</h3>
          {subtitle && <p className="text-xs text-sl-muted">{subtitle}</p>}
        </div>
        {resolved?.badge && (
          <span className="shrink-0 rounded border border-sl-border bg-sl-surface-2 px-2 py-0.5 font-mono text-xs text-sl-muted">
            {resolved.badge}
          </span>
        )}
      </div>

      {mode === 'embed' && resolved?.summaryFields && resolved.summaryFields.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 pt-1 text-xs">
          {resolved.summaryFields.map((field) => (
            <div key={field.label} className="rounded border border-sl-border bg-sl-canvas px-2.5 py-1.5">
              <dt className="text-sl-muted">{field.label}</dt>
              <dd className="font-mono tabular-nums text-sl-text">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex justify-end pt-1">
        <button type="button" onClick={open} className="sl-btn-ghost text-xs">
          {t(ctx.locale, 'openFull')}
        </button>
      </div>
    </div>
  );
}

export default definierePlugin({
  manifest: manifestJson as unknown as PluginManifest,
  HauptAnsicht: TemplateMainView,
  EntityEmbed: TemplateEntityEmbed,
});
