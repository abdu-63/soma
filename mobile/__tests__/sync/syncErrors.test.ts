import {
  SYNC_ERROR_MESSAGES,
  classifySyncError,
  createSyncError,
  createValidationSyncError,
  isMissingFunctionError,
  withSyncErrorEntity,
} from '@/sync';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

describe('syncErrors — classification des erreurs', () => {
  it('classe réseau, auth/RLS, serveur/schéma et validation', () => {
    expect(classifySyncError({ status: 0, message: 'Network request failed' })).toBe('network');
    expect(classifySyncError(new Error('Failed to fetch'))).toBe('network');
    expect(classifySyncError({ message: 'timeout' })).toBe('network');

    expect(classifySyncError({ status: 401, message: 'JWT expired' })).toBe('auth');
    expect(classifySyncError({ status: 403 })).toBe('auth');
    expect(classifySyncError({ code: '42501', message: 'permission denied' })).toBe('auth');

    expect(classifySyncError({ status: 500, message: 'boom' })).toBe('server');
    expect(classifySyncError({ status: 429 })).toBe('server');
    expect(classifySyncError({ code: 'XX000', message: 'internal error' })).toBe('server');
  });

  it('classe les codes schéma/DB indisponible en server (pas validation)', () => {
    for (const code of ['42703', '42P01', '42883', 'PGRST205']) {
      expect(classifySyncError({ code, message: 'schema cache missing' })).toBe('server');
    }
    expect(classifySyncError({ code: '23514', message: 'check constraint' })).toBe('validation');
    expect(classifySyncError({ code: '23505', message: 'duplicate key' })).toBe('validation');
    expect(classifySyncError({ status: 400, message: 'bad request' })).toBe('validation');
  });

  it('construit les erreurs normalisées et attache l’entité bloquée', () => {
    const validation = createValidationSyncError(100, 'program', 'prog-1');
    expect(validation).toEqual({
      kind: 'validation',
      message: SYNC_ERROR_MESSAGES.validation,
      at: 100,
      entity: 'program',
      entityId: 'prog-1',
    });
    expect(withSyncErrorEntity(createCreateError(), 'log', 's1')).toMatchObject({
      kind: 'validation',
      entity: 'log',
      entityId: 's1',
    });
    expect(createSyncError({ code: '42703', message: 'column missing' }, 200)).toEqual({
      kind: 'server',
      message: SYNC_ERROR_MESSAGES.server,
      at: 200,
    });
    expect(isMissingFunctionError({ code: 'PGRST202', message: 'missing' })).toBe(true);
    expect(isMissingFunctionError({ code: '42883', message: 'does not exist' })).toBe(true);
    expect(isMissingFunctionError({ code: '42501', message: 'permission denied' })).toBe(false);
  });
});

function createCreateError() {
  return { kind: 'validation' as const, message: SYNC_ERROR_MESSAGES.validation, at: 100 };
}
