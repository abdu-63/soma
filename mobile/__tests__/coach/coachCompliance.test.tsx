import fs from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react-native';

import { LEGAL_COPY, PRIVACY_POLICY_VERSION, SUBPROCESSORS, SUBPROCESSORS_SUMMARY } from '@/legal';
import { PrivacyPolicyContent } from '@/screens';
import { ThemeProvider } from '@/theme';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    GestureDetector: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    usePanGesture: () => ({}),
  };
});

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const ROOT = path.resolve(__dirname, '../../..');

function read(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

describe('conformité P5 — politique de confidentialité et transparence IA', () => {
  const privacy = read('privacy.html');
  const privacyFlat = privacy.replace(/\s+/g, ' ');
  const mentions = read('mentions-legales.html');
  const mentionsFlat = mentions.replace(/\s+/g, ' ');

  it('la politique publiée documente le coach IA, les fournisseurs, les données, la conservation et l’AI Act', () => {
    expect(privacy).toContain('Coach IA');
    expect(privacy).toContain('Groq');
    expect(privacy).toContain('NVIDIA NIM');
    expect(privacy).toContain('UE AI Act');
    expect(privacy).toContain('dispositif médical');
    expect(privacy).toContain('pas un avis médical');
    expect(privacy).toContain('ai_conversations');
    expect(privacy).toContain('ai_messages');
    expect(privacy).toContain('ai_usage');
    expect(privacy).toContain('ai_ip_usage');
    expect(privacy).toContain('30 jours');
    expect(privacyFlat).toContain('Soma n’entraîne pas de modèle propre');
    expect(privacyFlat).toContain('purge globale');
    expect(privacyFlat).toContain('empreinte HMAC-SHA256');
    expect(privacyFlat).toContain('non liée au compte');
    expect(privacyFlat).toContain('inclus dans l’export JSON du compte');
    expect(privacy).toContain('aucun paywall');
    expect(privacy).toContain('privacy_policy');
    expect(privacy).toContain('2026-12-26');
    expect(PRIVACY_POLICY_VERSION).toBe('v1-2026-12-26');
    expect(privacy).not.toContain('(à venir, lot P5)');
    expect(privacy).not.toContain('inactif aujourd’hui');
    expect(privacyFlat).toContain('delete_own_account');
    expect(privacyFlat).toContain('créer la séance manuellement');
    expect(mentions).toContain('pas un dispositif médical');
    expect(mentionsFlat).toContain('tu dialogues avec une IA');
    expect(mentions).not.toContain('non actif à ce jour');
  });

  it('garde les formulations légales clés cohérentes entre l’app, les pages HTML et les sous-traitants', () => {
    for (const value of [
      LEGAL_COPY.aiTransparency,
      LEGAL_COPY.aiData,
      LEGAL_COPY.aiProviders,
      LEGAL_COPY.aiRetention,
      LEGAL_COPY.aiNotTraining,
    ]) {
      expect(value.length).toBeGreaterThan(20);
    }
    expect(LEGAL_COPY.aiTransparency).toContain('UE AI Act');
    expect(LEGAL_COPY.aiTransparency).toContain('dispositif médical');
    expect(LEGAL_COPY.aiRetention).toContain('ai_conversations');
    expect(LEGAL_COPY.aiRetention).toContain('delete_own_account');
    expect(LEGAL_COPY.aiProviders).toContain('Groq');
    expect(LEGAL_COPY.aiProviders).toContain('NVIDIA NIM');
    expect(LEGAL_COPY.aiRetention).toContain('purgés globalement au-delà de 30 jours');
    expect(LEGAL_COPY.aiRetention).toContain('non liée au compte');
    expect(LEGAL_COPY.aiRetention).toContain('export JSON');
    expect(LEGAL_COPY.aiNotTraining).toContain('Soma n’entraîne pas de modèle propre');
    expect(LEGAL_COPY.aiNotTraining).toContain('n’envoie aucun identifiant de compte');
    expect(LEGAL_COPY.aiNotTraining).toContain('revérifiées avant la mise en service');
    expect(LEGAL_COPY.aiNotTraining).not.toContain('retient les options');
    expect(privacy).toContain('Soma n’est pas un dispositif médical');
    expect(LEGAL_COPY.aiTransparency).toContain('Soma n’est pas un dispositif médical');
    expect(privacy).toContain('Tant que tu ne les supprimes pas');
    expect(LEGAL_COPY.aiRetention).toContain('conservées tant que tu ne les supprimes pas');

    const groq = SUBPROCESSORS.find((item) => item.name === 'Groq');
    const nvidia = SUBPROCESSORS.find((item) => item.name === 'NVIDIA NIM');
    expect(groq?.status).toBe('active');
    expect(nvidia?.status).toBe('active');
    expect(SUBPROCESSORS_SUMMARY).toContain('Groq');
    expect(SUBPROCESSORS_SUMMARY).toContain('NVIDIA NIM');
    expect(SUBPROCESSORS_SUMMARY).not.toContain('lorsque le coach IA');
  });

  it('PrivacyPolicyContent expose la section IA, les fournisseurs et les tableaux ai_*', async () => {
    await render(
      <ThemeProvider initialPreference="light">
        <PrivacyPolicyContent />
      </ThemeProvider>
    );
    const section = screen.getByTestId('privacy-section-ai');
    expect(section).toHaveTextContent(/Coach IA \(intelligence artificielle\)/);
    expect(section).toHaveTextContent(/UE AI Act/);
    expect(section).toHaveTextContent(/Groq/);
    expect(section).toHaveTextContent(/NVIDIA NIM/);
    expect(section).toHaveTextContent(/dispositif médical/);
    expect(section).toHaveTextContent(/ai_conversations/);
    expect(section).toHaveTextContent(/ai_messages/);
    expect(section).toHaveTextContent(/ai_usage/);
    expect(section).toHaveTextContent(/ai_ip_usage/);
    expect(section).toHaveTextContent(/purgée globalement au-delà de 30 jours/);
    expect(section).toHaveTextContent(/export JSON/);
    expect(section).toHaveTextContent(/Soma n’entraîne pas de modèle propre/);
    expect(screen.getByTestId('privacy-section-retention')).toHaveTextContent(/ai_conversations/);
    expect(screen.getByTestId('privacy-section-retention')).toHaveTextContent(
      /purgés globalement au-delà de 30 jours/
    );
    expect(screen.getByTestId('privacy-section-subprocessors')).toHaveTextContent(/Groq/);
    expect(screen.getByTestId('privacy-section-subprocessors')).not.toHaveTextContent(/à venir/);
    expect(screen.getByTestId('privacy-section-rights')).toHaveTextContent(/ai_conversations/);
  });
});

describe('conformité P5 — Edge Function, migrations 0011/0012 et secrets', () => {
  const edgeIndex = read('supabase/functions/ai-coach/index.ts');
  const edgeSchemas = read('supabase/functions/ai-coach/schemas.ts');
  const edgePrompt = read('supabase/functions/ai-coach/prompt.ts');
  const edgeProviders = read('supabase/functions/ai-coach/providers.ts');
  const edgeReadme = read('supabase/functions/ai-coach/README.md');
  const migration = read('supabase/migrations/20261226000011_p5_ai_coach.sql');
  const migrationFixes = read('supabase/migrations/20261226000012_p5_fixes.sql');
  const checks = read('supabase/tests/p5_checks.sql');

  it('l’Edge Function garde les clés côté serveur, vérifie JWT + consentement + quota et bascule Groq → NVIDIA NIM', () => {
    expect(edgeIndex).toContain("Deno.env.get('GROQ_API_KEY')");
    expect(edgeIndex).toContain("Deno.env.get('NVIDIA_NIM_API_KEY')");
    expect(edgeIndex).toContain('auth.getUser(token)');
    expect(edgeIndex).toContain("PRIVACY_POLICY_VERSION = 'v1-2026-12-26'");
    expect(edgeIndex).not.toContain('--no-verify-jwt');
    expect(edgeIndex).toContain("from('consents')");
    expect(edgeIndex).toContain("rpc('soma_ai_consume_quota'");
    expect(edgeIndex).toContain("rpc('soma_ai_refund_quota', {");
    expect(edgeIndex).toContain('p_user_id: userId');
    expect(edgeIndex).not.toContain('refundQuota(userClient');
    expect(edgeIndex).toContain("rpc('soma_ai_consume_ip_quota'");
    expect(edgeIndex).toContain("'consent_required'");
    expect(edgeIndex).toContain("'conversation_not_found'");
    expect(edgeIndex).toContain("'quota_exceeded'");
    expect(edgeIndex).toContain("'provider_unavailable'");
    expect(edgeIndex).toContain("'invalid_request'");
    expect(edgeIndex).toContain('Access-Control-Allow-Origin');
    expect(edgeIndex).toContain('AI_IP_HASH_SECRET');
    expect(edgeIndex).toContain("'HMAC'");
    expect(edgeIndex).toContain('hops[hops.length - 1]');
    expect(edgeIndex).toContain('secondsUntilUtcMidnight');
    expect(edgeIndex).not.toContain('retryAfterSec: 900');
    expect(edgeIndex).toContain("reason: 'refund_failed'");
    expect(edgeIndex).toContain('if (!error) return');
    expect(edgeIndex).not.toContain('console.log(' + 'request.message');
    expect(edgeIndex).not.toMatch(
      /console\.(log|error|warn)\([^)]*(message|content|token|apiKey)/i
    );

    expect(edgeProviders).toContain('GROQ_ENDPOINT');
    expect(edgeProviders).toContain('NVIDIA_NIM_ENDPOINT');
    expect(edgeProviders.indexOf('groqApiKey')).toBeLessThan(edgeProviders.indexOf('nvidiaApiKey'));
    expect(edgeProviders).toContain("reason: 'http'");
    expect(edgeProviders).toContain('AbortController');
    expect(edgeProviders).toContain('response_format');

    expect(edgePrompt).toContain('dispositif médical');
    expect(edgePrompt).toContain('professionnel de santé');
    expect(edgePrompt).toContain('diagnostic');
    expect(edgePrompt).toContain('<donnees_utilisateur>');
    expect(edgePrompt).toContain('<message_utilisateur>');
    expect(edgePrompt).toContain('DONNÉE non fiable');
    expect(edgePrompt).toContain('sessionProposal');

    expect(edgeSchemas).toContain('program_session_proposal');
    expect(edgeSchemas).toContain('unknown_exercise');
    expect(edgeSchemas).toContain("reason: 'invalid'");
    expect(edgeSchemas).toContain('MAX_PROPOSAL_EXERCISES = 15');
    expect(edgeSchemas).toContain('MAX_PROPOSAL_SETS = 10');
    expect(edgeSchemas).toContain('MAX_PROPOSAL_REST_SEC = 300');
    expect(edgeSchemas).toContain('catalogIds: Iterable<string>');
    expect(edgeSchemas).not.toContain('instanceof Set');
  });

  it('fournit des tests comportementaux Deno pour les providers, schémas et le prompt', () => {
    const providersTest = read('supabase/functions/ai-coach/providers_test.ts');
    const schemasTest = read('supabase/functions/ai-coach/schemas_test.ts');
    const promptTest = read('supabase/functions/ai-coach/prompt_test.ts');
    expect(providersTest).toContain("from '@std/assert'");
    expect(providersTest).toContain('globalThis.fetch');
    expect(providersTest).toContain('429');
    expect(providersTest).toContain('timeout');
    expect(providersTest).toContain("reason: 'invalid_output'");
    expect(providersTest).toContain('assert(!result.ok)');
    expect(providersTest).toContain('assertEquals');
    expect(schemasTest).toContain('validateSessionProposal');
    expect(schemasTest).toContain('parseModelOutput');
    expect(schemasTest).toContain('unknown_exercise');
    expect(schemasTest).toContain('```json');
    expect(schemasTest).toContain('coachRequestSchema');
    expect(promptTest).toContain('sanitizeUntrusted');
    expect(promptTest).toContain('DONNEES_UTILISATEUR');
    expect(promptTest).toContain('buildProviderMessages');
    expect(promptTest).toContain('SYSTEM_PROMPT');
    expect(edgeReadme).toContain('deno check index.ts');
    expect(edgeReadme).toContain('deno lint');
    expect(edgeReadme).toContain('deno test --allow-env');
  });

  it('la documentation de déploiement garde la vérification JWT et ne contient aucune clé', () => {
    expect(edgeReadme).toContain('functions deploy ai-coach');
    expect(edgeReadme).toContain('secrets set');
    expect(edgeReadme).toContain('GROQ_API_KEY');
    expect(edgeReadme).toContain('NVIDIA_NIM_API_KEY');
    expect(edgeReadme).toContain('AI_IP_HASH_SECRET');
    expect(edgeReadme).not.toMatch(/gsk_[A-Za-z0-9]{10,}/);
    expect(edgeReadme).not.toMatch(/nvapi-[A-Za-z0-9_-]{10,}/);
    const deployLine = edgeReadme
      .split('\n')
      .find((line) => line.includes('functions deploy ai-coach'));
    expect(deployLine).toBeDefined();
    expect(deployLine ?? '').not.toContain('--no-verify-jwt');
    expect(edgeReadme).toContain('CAPTCHA (non implémenté)');
    expect(edgeReadme).toContain("Soma n'entraîne pas de modèle propre");
    expect(edgeReadme).not.toContain('retient les options');
    expect(edgeReadme).toContain('soma_ai_refund_quota(p_user_id uuid)');
    expect(edgeReadme).toContain('minuit UTC');
  });

  it('la migration 0011 est idempotente/transactionnelle et couvre tables, RLS, RPC, purge compte', () => {
    expect(migration).toContain('begin;');
    expect(migration).toContain('commit;');
    expect(migration).toContain('notify pgrst');
    for (const table of ['ai_conversations', 'ai_messages', 'ai_usage', 'ai_ip_usage']) {
      expect(migration).toContain(`create table if not exists public.${table}`);
      expect(migration).toContain(`alter table public.${table} enable row level security`);
    }
    expect(migration).toContain('create or replace function public.soma_ai_consume_quota');
    expect(migration).toContain('create or replace function public.soma_ai_refund_quota');
    expect(migration).toContain('create or replace function public.soma_ai_consume_ip_quota');
    expect(migration).toContain('create or replace function public.delete_own_account()');
    expect(migration).toContain('delete from public.ai_messages');
    expect(migration).toContain('delete from public.ai_conversations');
    expect(migration).toContain('delete from public.ai_usage');
    expect(migration).toContain("set search_path = ''");
    expect(migration).toContain("at time zone 'UTC'");
    expect(migration).toContain('usage_date < v_day - 30');
    expect(migration).toContain(
      'revoke all on function public.soma_ai_consume_ip_quota(text, integer) from public, anon, authenticated'
    );
    expect(migration).toContain(
      'grant execute on function public.soma_ai_consume_ip_quota(text, integer) to service_role'
    );
    expect(migration).not.toContain('GROQ_API_KEY');
    expect(migration).not.toContain('NVIDIA_NIM_API_KEY');
    expect(checks).toContain('A_APPLIQUER_0011');
    expect((checks.match(/as resultat;/g) ?? []).length).toBe(8);
    expect(checks).toContain('soma_ai_consume_quota');
    expect(checks).toContain('delete_own_account()');
  });

  it('la migration 0012 durcit le remboursement de quota et purge globalement les compteurs', () => {
    expect(migrationFixes).toContain('begin;');
    expect(migrationFixes).toContain('commit;');
    expect(migrationFixes).toContain('notify pgrst');
    expect(migrationFixes).toContain('drop function if exists public.soma_ai_refund_quota();');
    expect(migrationFixes).toContain(
      'create or replace function public.soma_ai_refund_quota(p_user_id uuid)'
    );
    expect(migrationFixes).toContain(
      'revoke all on function public.soma_ai_refund_quota(uuid) from public, anon, authenticated'
    );
    expect(migrationFixes).toContain(
      'grant execute on function public.soma_ai_refund_quota(uuid) to service_role'
    );
    expect(migrationFixes).toContain(
      'delete from public.ai_usage\n   where usage_date < v_day - 30;'
    );
    expect(migrationFixes).toContain(
      'delete from public.ai_ip_usage\n   where usage_date < v_day - 30;'
    );
    expect(migrationFixes).toContain("set search_path = ''");
    expect(migrationFixes).not.toContain(
      'where u.user_id = v_user\n     and u.usage_date < v_day - 30;'
    );
    expect(migrationFixes).not.toContain('GROQ_API_KEY');
    expect(checks).toContain('A_APPLIQUER_0012');
    expect(checks).toContain('soma_ai_refund_quota(uuid)');
    expect(checks).toContain('is not null');
    expect(checks).toContain('delete from public.ai_usage');
    expect(checks).toContain('delete from public.ai_ip_usage');
    expect(checks).toContain('where usage_date < v_day - 30');
  });

  it('les exemples d’environnement documentent les noms de secrets sans aucune valeur', () => {
    const rootEnv = read('.env.example');
    const mobileEnv = read('mobile/.env.example');
    expect(rootEnv).toContain('GROQ_API_KEY');
    expect(rootEnv).toContain('NVIDIA_NIM_API_KEY');
    expect(rootEnv).toContain('AI_IP_HASH_SECRET');
    expect(mobileEnv).toContain('GROQ_API_KEY');
    expect(mobileEnv).toContain('NVIDIA_NIM_API_KEY');
    expect(mobileEnv).not.toMatch(/^GROQ_API_KEY=/m);
    expect(mobileEnv).not.toMatch(/^NVIDIA_NIM_API_KEY=/m);
    for (const content of [rootEnv, mobileEnv]) {
      expect(content).not.toMatch(/gsk_[A-Za-z0-9]{10,}/);
      expect(content).not.toMatch(/nvapi-[A-Za-z0-9_-]{10,}/);
    }
    expect(read('supabase/README.md')).toContain('20261226000011_p5_ai_coach.sql');
    expect(read('supabase/README.md')).toContain('20261226000012_p5_fixes.sql');
    expect(read('supabase/README.md')).toContain('functions deploy ai-coach');
  });
});
