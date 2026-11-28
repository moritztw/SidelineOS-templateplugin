# SIdelineOS-templateplugin

Minimales, funktionsfreies Plugin-Template für **[SidelineOS-Core v0.2.0](https://github.com/moritztw/SidelineOS-core)** auf Basis von **`@sidelineos/plugin-sdk` v2.0**.
Es erfüllt alle Manifest-, 4-Ebenen-Navigations-, Design-Token- und Bundle-Anforderungen, damit es direkt installiert werden kann und als Kopiervorlage für neue Fach-, System- oder Headless-Plugins dient.

## Struktur

```text
├── .github/workflows/release.yml   # Release-Bundle (<id>.tar.gz + .sha256 + plugin.json)
├── LICENSE                         # GNU AGPLv3
├── plugin.json                     # Deklaratives SDK-v2.0-Manifest (Single Source of Truth)
├── scripts/
│   ├── build.mjs                   # esbuild -> dist/client.js (mit Core-ImportMap-Externals)
│   ├── dev.mjs                     # Lokale Host-Vorschau auf Port 3000 (SDK-v2.0-ImportMap)
│   └── pack.mjs                    # USTAR .tar.gz + .sha256 -> build-release/<id>.tar.gz
├── src/
│   ├── sdk.d.ts                    # Lokale Typ-Verträge (@sidelineos/plugin-sdk v2.0.0)
│   └── client.tsx                  # Minimaler definierePlugin-Export (HauptAnsicht mit sl-Tokens)
└── tests/
    └── plugin.test.mjs             # Contract-Tests (node:test)
```

## Lokale Entwicklung & Prüfung

```bash
npm install --legacy-peer-deps
npm run dev         # Lokale SidelineOS-Host-Vorschau auf http://localhost:3000
npm run lint        # TypeScript-Prüfung (tsc --noEmit)
npm test            # Build + Contract-Tests (node:test)
npm run pack:plugin # Erzeugt build-release/templateplugin.tar.gz + .sha256 + plugin.json
```

> **Hinweis zu `@sidelineos/plugin-sdk`:** Der Core stellt das SDK zur Laufzeit über die Browser-ImportMap (`/api/v2/plugins/runtime/_shared/sdk.js`) bereit. Für eigenständige Repos und CI liefert `src/sdk.d.ts` alle v2.0-Typen direkt mit.

## Installation in SidelineOS-Core v0.2.0

1. **Core Notfall-Admin (`/admin/system/recovery`) — Upload oder HTTPS-URL:**
   - Lokal `npm run pack:plugin` ausführen und `build-release/templateplugin.tar.gz` hochladen, **oder**
   - nach einem GitHub-Release (`git tag v2.0.0 && git push origin v2.0.0`) die Release-Asset-URL `https://github.com/moritztw/SIdelineOS-templateplugin/releases/latest/download/templateplugin.tar.gz` eintragen.
2. **Automatisches Bootstrapping (`CORE_BOOTSTRAP_PLUGINS`):**
   - Die `.tar.gz`-URL oder einen lokalen Archivpfad in `CORE_BOOTSTRAP_PLUGINS` der Core-`.env` aufnehmen.
3. **Optional über System-Plugins:**
   - Mit `SidelineOS-plugin-store` über Katalog/Release-Management oder in Dev-Umgebungen (`ALLOW_DEV_PLUGINS=true`) über `SidelineOS-dev-git-tools`.

## Verbindliche Navigations- & Design-Richtlinien (Core v0.2.0)

Alle Plugins müssen die [Navigationsrichtlinien des Cores](https://github.com/moritztw/SidelineOS-core/blob/dev/docs/navigation-guidelines.md) einhalten:

- **4-Ebenen-Navigation:** Ebene 0 (`CoreTopBar`) und Ebene 2 (`ContextSidebar`) gehören ausschließlich dem Core — Plugins rendern **keine** eigene TopBar oder Sidebar.
- **Deklaratives Manifest (`plugin.json`):** `navigation.surface` (`'app' | 'system' | 'headless'`), `navigation.scopes` (`'team' | 'club' | 'global'`) sowie maximal **3 `sidebarGroups`** mit eindeutigen `routeSegment`s (`[a-z0-9-]+`) für echte Browser-Routen (`/modules/<id>/<routeSegment>`).
- **Strikte Admin-Trennung:** Einstellungs-Panels werden über `navigation.settingsPanels` gezielt an `/settings/account/*` (`ui:account-panel`), `/admin/club/*` (`ui:club-panel`) oder `/admin/system/*` (`ui:system-panel`) angedockt.
- **Archivierte Teams (`ctx.isReadOnly`):** Bei `ctx.isReadOnly === true` schreibende Buttons ausblenden/deaktivieren; Lese- und Download-Ansichten bleiben aktiv.
- **Design-System:** Ausschließlich semantische `sl-*`-Tokens (`bg-sl-canvas`, `bg-sl-surface`, `border-sl-border`, `text-sl-heading`, `text-sl-primary`, `text-sl-muted`, `bg-sl-accent`) sowie `font-mono tabular-nums` für Zahlen, Größen und Versionen.

## Neues Plugin aus diesem Template ableiten

1. **`plugin.json` anpassen:** `id`, `name`, `kurzbeschreibung`, `author`, `repositoryUrl`, `icon`, `permissions` und `navigation` (`surface`, `scopes`, bis zu 3 `sidebarGroups` und/oder `settingsPanels`).
2. **Frontend (`src/client.tsx`):**
   - `HauptAnsicht` (für `surface: 'app'`) wertet `ctx.activeView` aus und nutzt `ctx.navigateToView(routeSegment)` für Wechsel zwischen Sidebar-Ansichten (`/modules/<id>/<routeSegment>`).
   - Schreibende UI-Aktionen bei `ctx.isReadOnly === true` (archiviertes Team) ausblenden oder deaktivieren.
   - Ausschließlich semantische Core-Design-Tokens verwenden.
3. **Optional: Einstellungs-Panels (`SettingsPanel`):**
   - In `plugin.json` unter `navigation.settingsPanels` (`target: 'account' | 'club' | 'system'`) registrieren, passende Permission (`ui:account-panel` / `ui:club-panel` / `ui:system-panel`) ergänzen und `SettingsPanel` an `definierePlugin(...)` übergeben.
4. **Optional: Headless-/Theme-Plugin:**
   - `navigation: { surface: 'headless', scopes: ['global'] }`, `permissions: ['theme:presets']` und `themes: [...]` in `plugin.json` definieren.
5. **Optional: Backend (`src/server.ts` -> `dist/server.js`):**
   - `definiereBackendPlugin({ manifest, migrations, handleRequest })` nutzen; Storage über `ctx.storage` (`storage:team-rw` / `storage:club-rw`), Rollen über `ctx.effektiveTeamRolle` und Gruppen über `ctx.userGroups` prüfen.

---

## Bestehende Plugins auf SDK v2.0 aktualisieren (Migration von Template v0.1.x / v0.2.0)

Wenn ein Plugin auf Basis einer früheren Template-Version (**SDK v1.0**, z. B. `v0.1.1` oder `v0.2.0`) erstellt wurde, sind folgende Breaking Changes aus dem [Core-Migrationsleitfaden](https://github.com/moritztw/SidelineOS-core/blob/dev/docs/sdk-v2-migration.md) umzusetzen:

### 1. Manifest umbenennen & auf SDK v2.0 umstellen (`plugin.manifest.json` -> `plugin.json`)
- Datei **`plugin.manifest.json` in `plugin.json` umbenennen** (`MinimalArchiveInstaller` prüft strikt auf `plugin.json`).
- `sdkVersion` auf `"2.0"` und `minCoreVersion` auf `"0.2.0"` setzen; `autor` -> `author`.
- Veraltete v1-Felder entfernen (`status`, `standardAktiviert`, `dbPrefix`, `settingsAnker`, `hideHubTile`).
- Neues Pflichtfeld `navigation` (`surface`, `scopes`, optional max. 3 `sidebarGroups` und/oder `settingsPanels`) hinzufügen.
- Berechtigungen anpassen:
  - `team:read`, `team:roster-read`, `s3:cleanup-queue` entfallen.
  - `db:plugin-tables` -> `db:plugin-schema`
  - `s3:team-rw` -> `storage:team-rw` (oder `storage:club-rw`), `s3Prefix` -> `storagePrefix`
  - Neue Standard-Scopes bei Bedarf: `theme:presets`, `ui:account-panel`, `ui:club-panel`, `ui:system-panel`.

### 2. `package.json`, `src/sdk.d.ts`, Packaging & Release-Workflow aktualisieren
- In `package.json`: `"@sidelineos/plugin-sdk": "^2.0.0"` in `peerDependencies`.
- `src/sdk.d.ts` vollständig aus diesem Template übernehmen.
- `scripts/pack.mjs` und `.github/workflows/release.yml` auf `plugin.json` und `<id>.tar.gz` umstellen.

### 3. Frontend (`src/client.tsx`) migrieren
- Export auf `definierePlugin({ manifest, HauptAnsicht, OeffentlicheAnsicht?, SettingsPanel? })` umstellen (`defaultTab`, `getTabs`, `PrimaerAktion`, `renderMainView`, `renderPublicShareView`, `Provider` und `settingsPanels`-Objekt entfallen).
- **Wichtig:** `uebersetzeSchluessel` und `createPluginTranslator` werden in SDK v2.0 nicht mehr von `@sidelineos/plugin-sdk` exportiert — stattdessen einen eigenen kompakten i18n-Helfer im Plugin nutzen.
- Kontext-Props umstellen:
  - `ctx.teamRolle` / `ctx.aktiveTeamAnsicht` -> `ctx.effektiveTeamRolle` (`'TEAM_ADMIN' | 'STAFF' | 'MEMBER'`, inkl. `CLUB_ADMIN -> TEAM_ADMIN`-Kaskade) & `ctx.clubRolle`
  - `ctx.aktuellerTab` / `ctx.onTabWechseln` -> `ctx.activeView` / `ctx.navigateToView(routeSegment)`
  - Neu berücksichtigen: `ctx.club`, `ctx.userGroups` (`string[]`), `ctx.isReadOnly` (Schreibaktionen bei archivierten Teams sperren), `ctx.apiFetch(subPfad, init)` (Basis-URL `/api/v2/plugins/:id/...`).
- Alle festen Farben (`slate-*`, `#...`) durch semantische `sl-*`-Tokens ersetzen (`bg-sl-canvas`, `bg-sl-surface`, `border-sl-border`, `text-sl-heading`, `text-sl-primary`, `text-sl-muted`, `bg-sl-accent`).

### 4. Backend (`src/server.ts`, falls vorhanden) migrieren
- `ctx.s3` -> `ctx.storage` (inkl. optionalem `fileSizeBytes` beim Presign gegen Vereins-Quotas).
- `ctx.userUnits` -> `ctx.userGroups` (`string[]`).
- `ctx.teamRolle` -> `ctx.effektiveTeamRolle` & `ctx.clubRolle`, sowie `ctx.isReadOnly` beachten.
- Saisons/Kategorien bei Bedarf in einer eigenen Tabelle im Plugin-Schema (`plugin_<id>`) führen statt über Core-Felder.

### 5. Abschließende Prüfung
```bash
npm run lint && npm test && npm run pack:plugin
```

## Lizenz

GNU Affero General Public License v3.0 (AGPLv3) — siehe `LICENSE`.
