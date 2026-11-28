import { File, Paths } from 'expo-file-system';

/*
 * Small JSON files in the app's private documents folder, for data that is not
 * secret but too large for the Keychain (≈2 KB per value): quick actions and
 * clipboard history. Removed together with the app.
 */

export async function readFileJson<T>(name: string, fallback: T): Promise<T> {
  try {
    const f = new File(Paths.document, name);
    if (!f.exists) return fallback;
    return JSON.parse(await f.text()) as T;
  } catch {
    return fallback;
  }
}

export async function writeFileJson(name: string, value: unknown): Promise<void> {
  try {
    const f = new File(Paths.document, name);
    if (!f.exists) f.create();
    f.write(JSON.stringify(value));
  } catch {
    /* best effort */
  }
}

export function deleteFile(name: string) {
  try {
    const f = new File(Paths.document, name);
    if (f.exists) f.delete();
  } catch {
    /* ignore */
  }
}
