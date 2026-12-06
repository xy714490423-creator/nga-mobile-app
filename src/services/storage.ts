import AsyncStorage from '@react-native-async-storage/async-storage';
import { createNgaStorage, type KeyValueStorage } from './storageCore';

export type { KeyValueStorage };
export { createNgaStorage };
export const ngaStorage = createNgaStorage(AsyncStorage);
