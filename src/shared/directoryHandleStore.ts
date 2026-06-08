const DB_NAME = 'opc-note-clipper';
const STORE_NAME = 'handles';
const EXPORT_DIR_KEY = 'exportDirectory';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function saveExportDirectoryHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, EXPORT_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadExportDirectoryHandle(): Promise<
  FileSystemDirectoryHandle | undefined
> {
  const db = await openDb();
  try {
    return await new Promise<FileSystemDirectoryHandle | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(EXPORT_DIR_KEY);
        request.onsuccess = () =>
          resolve(request.result as FileSystemDirectoryHandle | undefined);
        request.onerror = () => reject(request.error);
      },
    );
  } finally {
    db.close();
  }
}
