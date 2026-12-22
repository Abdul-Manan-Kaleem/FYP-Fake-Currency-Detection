/**
 * Scan history stored in the browser (IndexedDB), the web counterpart of the app's
 * SQLite database. Private to this browser on this device; nothing is uploaded.
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { VerificationResultModel } from '@/lib/core/models';
import { recordFromResult, type ScanRecord } from './scanRecord';
import { scansToCsv } from './csvExport';

const DB_NAME = 'scan_history';
const STORE = 'scans';

let dbPromise: Promise<IDBPDatabase> | null = null;
function db() {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      const s = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      s.createIndex('scannedAt', 'scannedAt');
    },
  });
  return dbPromise;
}

/** Saves one finished result. Returns the new id. */
export async function saveScan(result: VerificationResultModel): Promise<number> {
  const rec = recordFromResult(result);
  delete rec.id;
  return (await (await db()).add(STORE, rec)) as number;
}

/** Saves without ever disturbing the scan: a storage problem is only logged. */
export async function saveScanQuietly(result: VerificationResultModel): Promise<void> {
  try {
    await saveScan(result);
  } catch (e) {
    console.warn('Could not save scan to history', e);
  }
}

/** All saved scans, newest first. */
export async function allScans(): Promise<ScanRecord[]> {
  const rows = (await (await db()).getAll(STORE)) as ScanRecord[];
  return rows.sort((a, b) => (b.scannedAt.localeCompare(a.scannedAt) || (b.id ?? 0) - (a.id ?? 0)));
}

export async function deleteScan(id: number): Promise<void> {
  await (await db()).delete(STORE, id);
}

export async function clearScans(): Promise<void> {
  await (await db()).clear(STORE);
}

/** All scans as CSV text, oldest first (reads like a log). */
export async function exportCsv(): Promise<string> {
  return scansToCsv((await allScans()).reverse());
}
