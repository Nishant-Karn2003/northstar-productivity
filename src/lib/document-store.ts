const DATABASE_NAME = "northstar-files";
const STORE_NAME = "documents";
const DATABASE_VERSION = 1;

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(STORE_NAME)) {
      request.result.createObjectStore(STORE_NAME);
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Could not open local document storage."));
});

const perform = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = action(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not update local document storage."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Local document storage transaction failed."));
    transaction.oncomplete = () => database.close();
  });
};

export const saveLocalDocument = (key: string, file: Blob) =>
  perform("readwrite", (store) => store.put(file, key));

export const getLocalDocument = (key: string) =>
  perform<Blob | undefined>("readonly", (store) => store.get(key));

export const deleteLocalDocument = (key: string) =>
  perform<undefined>("readwrite", (store) => store.delete(key));
