import AsyncStorage from '@react-native-async-storage/async-storage';

import { asyncStorageAdapter } from '../../src/storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const mockedStorage = AsyncStorage as unknown as {
  getItem: jest.Mock;
  setItem: jest.Mock;
  removeItem: jest.Mock;
};

describe('asyncStorageAdapter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('délègue getItem, setItem et removeItem à AsyncStorage avec la clé', async () => {
    mockedStorage.getItem.mockResolvedValueOnce('{"ok":true}');

    await expect(asyncStorageAdapter.getItem('fullbody.v1')).resolves.toBe('{"ok":true}');
    expect(mockedStorage.getItem).toHaveBeenCalledWith('fullbody.v1');

    await asyncStorageAdapter.setItem('fullbody.v1', '{"schemaVersion":2}');
    expect(mockedStorage.setItem).toHaveBeenCalledWith('fullbody.v1', '{"schemaVersion":2}');

    await asyncStorageAdapter.removeItem('fullbody.v1');
    expect(mockedStorage.removeItem).toHaveBeenCalledWith('fullbody.v1');
  });
});
