import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Stale-while-revalidate cache for the startup read path.
 *
 * Every screen renders from the last successful fetch first (a few ms off
 * AsyncStorage) and swaps in fresh rows when the network answers. Nothing here
 * removes network latency; it removes the empty/zero frame before the data
 * arrives, which is what actually reads as slow.
 */
const PREFIX = 'finora_cache_v1:';

export async function readCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // A full disk or a closed app mid-write must never break a screen.
  }
}
