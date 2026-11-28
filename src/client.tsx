import {
  definierePlugin,
  type PluginAnsichtProps,
  type PluginManifest,
  type UnterstuetzteSprache,
} from '@sidelineos/plugin-sdk';
import manifest from '../plugin.json';

type TextKey =
  | 'title'
  | 'subtitle'
  | 'clubLabel'
  | 'teamLabel'
  | 'roleLabel'
  | 'groupsLabel'
  | 'viewLabel'
  | 'versionLabel'
  | 'readOnlyBadge'
  | 'none';

const WOERTERBUCH: Record<UnterstuetzteSprache, Record<TextKey, string>> = {
  de: {
    title: 'Template Plugin aktiv',
    subtitle: 'Minimale, funktionsfreie Vorlage für SidelineOS-Plugins (SDK v2.0).',
    clubLabel: 'Verein',
    teamLabel: 'Team',
    roleLabel: 'Effektive Rolle',
    groupsLabel: 'Gruppen',
    viewLabel: 'Aktive Ansicht',
    versionLabel: 'Version',
    readOnlyBadge: 'Archiviert · Lesemodus',
    none: '—',
  },
  en: {
    title: 'Template Plugin active',
    subtitle: 'Minimal, function-free starter template for SidelineOS plugins (SDK v2.0).',
    clubLabel: 'Club',
    teamLabel: 'Team',
    roleLabel: 'Effective role',
    groupsLabel: 'Groups',
    viewLabel: 'Active view',
    versionLabel: 'Version',
    readOnlyBadge: 'Archived · Read-only',
    none: '—',
  },
};

function t(locale: UnterstuetzteSprache, key: TextKey): string {
  return WOERTERBUCH[locale === 'en' ? 'en' : 'de'][key];
}

function TemplateMainView({ ctx }: PluginAnsichtProps) {
  const rolleAnzeige = ctx.effektiveTeamRolle
    ? ctx.clubRolle
      ? `${ctx.effektiveTeamRolle} (${ctx.clubRolle})`
      : ctx.effektiveTeamRolle
    : ctx.clubRolle ?? t(ctx.locale, 'none');

  const gruppenAnzeige =
    ctx.userGroups.length > 0 ? ctx.userGroups.join(', ') : t(ctx.locale, 'none');

  return (
    <section className="rounded-xl border border-sl-border bg-sl-surface p-6 space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-sl-heading">{t(ctx.locale, 'title')}</h2>
          <p className="text-sm text-sl-muted">{t(ctx.locale, 'subtitle')}</p>
        </div>
        {ctx.isReadOnly && (
          <span className="rounded-md border border-sl-border bg-sl-elevated px-2.5 py-1 font-mono text-xs text-sl-warning-text">
            {t(ctx.locale, 'readOnlyBadge')}
          </span>
        )}
      </header>

      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
        <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2">
          <dt className="text-xs text-sl-muted">{t(ctx.locale, 'clubLabel')}</dt>
          <dd className="font-medium text-sl-primary">
            {ctx.club?.name ?? t(ctx.locale, 'none')}
          </dd>
        </div>
        <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2">
          <dt className="text-xs text-sl-muted">{t(ctx.locale, 'teamLabel')}</dt>
          <dd className="font-medium text-sl-primary">
            {ctx.team?.name ?? t(ctx.locale, 'none')}
          </dd>
        </div>
        <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2">
          <dt className="text-xs text-sl-muted">{t(ctx.locale, 'roleLabel')}</dt>
          <dd className="font-mono text-sl-primary">{rolleAnzeige}</dd>
        </div>
        <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2">
          <dt className="text-xs text-sl-muted">{t(ctx.locale, 'groupsLabel')}</dt>
          <dd className="font-medium text-sl-primary">{gruppenAnzeige}</dd>
        </div>
        <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2">
          <dt className="text-xs text-sl-muted">{t(ctx.locale, 'viewLabel')}</dt>
          <dd className="font-mono text-sl-primary">{ctx.activeView || 'overview'}</dd>
        </div>
        <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-2">
          <dt className="text-xs text-sl-muted">{t(ctx.locale, 'versionLabel')}</dt>
          <dd className="font-mono tabular-nums text-sl-primary">v{manifest.version}</dd>
        </div>
      </dl>
    </section>
  );
}

export default definierePlugin({
  manifest: manifest as PluginManifest,
  HauptAnsicht: TemplateMainView,
});
