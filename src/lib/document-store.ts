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
    let result: T;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      database.close();
      reject(error);
    };
    try {
      const request = action(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => fail(request.error ?? new Error("Could not update local document storage."));
    } catch (error) {
      fail(error instanceof Error ? error : new Error("Could not update local document storage."));
      return;
    }
    transaction.onabort = () => fail(transaction.error ?? new Error("Local document storage transaction failed."));
    transaction.onerror = () => fail(transaction.error ?? new Error("Local document storage transaction failed."));
    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      database.close();
      resolve(result);
    };
  });
};

export const saveLocalDocument = (key: string, file: Blob) =>
  perform("readwrite", (store) => store.put(file, key));

export const getLocalDocument = (key: string) =>
  perform<Blob | undefined>("readonly", (store) => store.get(key));

export const deleteLocalDocument = (key: string) =>
  perform<undefined>("readwrite", (store) => store.delete(key));
