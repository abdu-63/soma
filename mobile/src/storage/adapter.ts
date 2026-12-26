import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Contrat minimal de persistance clé/valeur, asynchrone et remplaçable
 * (AsyncStorage aujourd'hui, autre backend plus tard) sans toucher au dépôt.
 */
export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const asyncStorageAdapter: StorageAdapter = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};
