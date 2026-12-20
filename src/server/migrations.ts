import type { PluginSqlMigration } from '@sidelineos/plugin-sdk';

/**
 * Streng vorwärtskompatible SQL-Migrationen (Expand-and-Contract).
 * Der Core setzt pro Query den `search_path` auf das isolierte Schema `plugin_templateplugin`.
 */
export const TEMPLATE_MIGRATIONS: readonly PluginSqlMigration[] = [
  {
    name: '001_initial_template_notes',
    sql: `
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'space')),
        scope_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_template_notes_scope_updated
        ON notes (scope_type, scope_id, updated_at DESC);

      CREATE INDEX IF NOT EXISTS idx_template_notes_creator_updated
        ON notes (created_by, updated_at DESC);
    `,
  },
];
