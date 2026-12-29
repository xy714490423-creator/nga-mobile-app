import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  deleteSecureItemNative,
  getSecureItemNative,
  isSecureStorageAvailable,
  setSecureItemNative,
} from '../../modules/nga-native-tools';
import {
  createNgaStorage,
  type KeyValueStorage,
  type SecureStorageAdapter,
} from './storageCore';

export type { KeyValueStorage, SecureStorageAdapter };
export { createNgaStorage };

const nativeSecureAdapter: SecureStorageAdapter | undefined = isSecureStorageAvailable
  ? {
      getItem: getSecureItemNative,
      setItem: setSecureItemNative,
      removeItem: deleteSecureItemNative,
    }
  : undefined;

export const ngaStorage = createNgaStorage(AsyncStorage, nativeSecureAdapter);
