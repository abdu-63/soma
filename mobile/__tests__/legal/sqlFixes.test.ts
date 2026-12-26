import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');

describe('migration P1.5 0007 et contrôles SQL', () => {
  it('la migration 0007 révoque les versions antérieures et garde le retrait multi-versions', () => {
    const file = path.join(ROOT, 'supabase/migrations/20261226000007_p1_5_fixes.sql');
    expect(fs.existsSync(file)).toBe(true);
    const sql = fs.readFileSync(file, 'utf8').toLowerCase();
    expect(sql).toContain('begin;');
    expect(sql).toContain('commit;');
    expect(sql).toContain('create or replace function public.soma_accept_consent');
    expect(sql).toContain('create or replace function public.soma_revoke_consent');
    expect(sql).toContain('c.version <> v_version');
    expect(sql).toContain('c.revoked_at is null');
    expect(sql).toContain('revoked_at = v_now');
    expect(sql).toContain('p_version text default null');
    expect(sql).toContain('v_version is null or c.version = v_version');
    expect(sql).toContain('security definer');
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain('grant execute on function public.soma_accept_consent');
    expect(sql).toContain('grant execute on function public.soma_revoke_consent');
  });

  it('les contrôles p1_5 vérifient signatures, search_path et portée multi-versions', () => {
    const sql = fs
      .readFileSync(path.join(ROOT, 'supabase/tests/p1_5_checks.sql'), 'utf8')
      .toLowerCase();
    expect(sql).toContain('pg_get_function_identity_arguments');
    expect(sql).toContain('p_document_url text default null::text');
    expect(sql).toContain('p_version text default null::text');
    expect(sql).toContain("cfg like 'search_path=%'");
    expect(sql).toContain('c.version <> v_version');
    expect(sql).toContain('v_version is null or c.version = v_version');
    expect(sql).not.toContain('soma_accept_consent|function');
  });
});
