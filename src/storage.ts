import type { Track } from './player'

export interface Playlist {
  /** Set once the playlist has been saved on the device. */
  id?: number
  name: string
  tracks: Track[]
}

const STORE = 'playlists'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('run-gaby-run', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Runs one request and resolves only when its transaction is committed. */
async function run<T>(mode: IDBTransactionMode, start: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = start(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? request.error)
    })
  } finally {
    db.close()
  }
}

export const loadPlaylists = (): Promise<Playlist[]> => run('readonly', (store) => store.getAll())

/** Saves a new playlist, including its songs, and returns its id. */
export const savePlaylist = ({ name, tracks }: Playlist): Promise<number> =>
  run('readwrite', (store) => store.add({ name, tracks })) as Promise<number>

export const deletePlaylist = (id: number): Promise<undefined> => run('readwrite', (store) => store.delete(id))
