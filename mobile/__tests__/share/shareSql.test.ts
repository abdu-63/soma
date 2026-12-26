import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');

describe('correctifs SQL P4 — migration 0010 et contrôles p4_checks', () => {
  const migration = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261226000010_p4_fixes.sql'),
    'utf8'
  );
  const migrationLower = migration.toLowerCase();
  const checks = fs.readFileSync(path.join(ROOT, 'supabase/tests/p4_checks.sql'), 'utf8');
  const checksLower = checks.toLowerCase();

  it('0010 est idempotente, transactionnelle et recharge PostgREST', () => {
    expect(migrationLower).toContain('begin;');
    expect(migrationLower).toContain('commit;');
    expect(migrationLower).toContain("notify pgrst, 'reload schema';");
    expect(migrationLower).toContain('create or replace function public.soma_create_share');
    expect(migrationLower).toContain('create or replace function public.soma_revoke_consent');
    expect(migrationLower).toContain('create or replace function public.soma_purge_shares');
    expect(migrationLower).toContain('drop policy if exists shares_insert_own');
    expect(migrationLower).toContain('drop policy if exists shares_update_own');
    expect(migrationLower).toContain('drop policy if exists shares_delete_own');
    expect(migrationLower).not.toMatch(/\bTODO\b/);
  });

  it('0010 révoque les écritures directes sur shares (SELECT seul pour authenticated)', () => {
    expect(migrationLower).toContain(
      'revoke insert, update, delete on table public.shares from authenticated;'
    );
    expect(migrationLower).toContain('grant select on table public.shares to authenticated;');
    expect(migrationLower).not.toContain(
      'grant select, insert, update, delete on table public.shares'
    );
  });

  it('0010 durcit soma_create_share : consentement courant, plafond 50, types JSON stricts', () => {
    expect(migration).toContain("c.version = 'v1-2026-12-26'");
    expect(migration).toContain("errcode = '54000'");
    expect(migration).toContain('>= 50');
    expect(migration).toContain('jsonb_object_keys');
    expect(migration).toContain('champ inattendu');
    expect(migration).toContain('dupliqué');
    expect(migration).toContain(
      "jsonb_typeof(p_payload -> 'programName') is distinct from 'string'"
    );
    expect(migration).toContain("jsonb_typeof(v_exercise -> 'reps') is distinct from 'string'");
  });

  it('0010 révoque les partages actifs au retrait du consentement et ajoute la purge', () => {
    expect(migrationLower).toContain('update public.shares s');
    expect(migrationLower).toContain("if v_type = 'privacy_policy' then");
    expect(migrationLower).toContain('owner_id = v_user');
    expect(migrationLower).toContain('delete from public.shares s');
    expect(migrationLower).toContain('make_interval(days => v_days)');
    expect(migrationLower).toContain(
      'grant execute on function public.soma_purge_shares(integer) to authenticated, service_role;'
    );
    expect(migrationLower).toContain(
      'revoke all on function public.soma_purge_shares(integer) from public, anon;'
    );
  });

  it('p4_checks reste exécutable avant 0009/0010 et signale les migrations manquantes', () => {
    expect(checksLower).toContain("to_regclass('public.shares') is null");
    expect(checksLower).toContain(
      "to_regprocedure('public.soma_create_share(jsonb, timestamptz, text)') is null"
    );
    expect(checksLower).toContain("'a_appliquer_0009'");
    expect(checksLower).toContain("'a_appliquer_0010'");
    expect(checksLower).toContain("position('''owner_id''' in pg_get_functiondef");
    expect(checksLower).not.toContain("position('owner_id' in pg_get_functiondef");
  });
});
