import type { Track } from './player'

export interface Playlist {
  /** Set once the playlist has been saved on the device. */
  id?: number
  name: string
  tracks: Track[]
  /** BPM that every song is matched to, if the playlist is locked. */
  lockedBpm?: number
}

interface StoredPlaylist {
  id: number
  name: string
  songIds: number[]
  lockedBpm?: number
}

type StoredSong = Track & { id: number }

const PLAYLISTS = 'playlists'
// Songs are stored apart from playlists so that editing a playlist does not rewrite its audio.
const SONGS = 'songs'

/** Version 1 kept the songs inside each playlist. Moves them to their own store. */
function moveSongsOut(playlists: IDBObjectStore, songs: IDBObjectStore): void {
  const cursorRequest = playlists.openCursor()
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result
    if (!cursor) return
    const { id, name, tracks } = cursor.value as { id: number; name: string; tracks: Track[] }
    const added = tracks.map((track) => songs.add(track))
    // Requests finish in order, so every song has its id once this one is done.
    songs.count().onsuccess = () => {
      cursor.update({ id, name, songIds: added.map((request) => request.result) })
      cursor.continue()
    }
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('run-gaby-run', 2)
    request.onupgradeneeded = ({ oldVersion }) => {
      const options = { keyPath: 'id', autoIncrement: true }
      const songs = request.result.createObjectStore(SONGS, options)
      if (oldVersion < 1) request.result.createObjectStore(PLAYLISTS, options)
      else moveSongsOut(request.transaction!.objectStore(PLAYLISTS), songs)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Runs one transaction. `start` returns a function that reads the result once it is committed. */
async function run<T>(
  mode: IDBTransactionMode,
  start: (playlists: IDBObjectStore, songs: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction([PLAYLISTS, SONGS], mode)
      const result = start(transaction.objectStore(PLAYLISTS), transaction.objectStore(SONGS))
      transaction.oncomplete = () => resolve(result())
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export const loadPlaylists = (): Promise<Playlist[]> =>
  run('readonly', (playlists, songs) => {
    const allPlaylists: IDBRequest<StoredPlaylist[]> = playlists.getAll()
    const allSongs: IDBRequest<StoredSong[]> = songs.getAll()
    return () => {
      const byId = new Map(allSongs.result.map((song) => [song.id, song]))
      return allPlaylists.result.map(({ id, name, songIds, lockedBpm }) => ({
        id,
        name,
        lockedBpm,
        tracks: songIds.flatMap((songId) => byId.get(songId) ?? []),
      }))
    }
  })

/**
 * Makes the saved copy match the playlist: stores new songs, deletes removed ones and keeps the order.
 * Sets the ids of anything new. Saves of the same playlist must not overlap.
 */
export const savePlaylist = (playlist: Playlist): Promise<void> =>
  run('readwrite', (playlists, songs) => {
    const { id, name, tracks, lockedBpm } = playlist
    const added = tracks.map(({ id, artist, title, bpm, shiftBpm, blob }) =>
      id === undefined ? songs.add({ artist, title, bpm, shiftBpm, blob }) : null,
    )
    let songIds: number[] = []
    let saved: IDBRequest<IDBValidKey>
    // Requests finish in order, so every new song has its id by the time this one is done.
    const previous: IDBRequest<StoredPlaylist | undefined> = playlists.get(id ?? -1)
    previous.onsuccess = () => {
      songIds = tracks.map((track, i) => track.id ?? (added[i]!.result as number))
      for (const old of previous.result?.songIds ?? []) if (!songIds.includes(old)) songs.delete(old)
      saved = playlists.put(id === undefined ? { name, songIds, lockedBpm } : { id, name, songIds, lockedBpm })
    }
    return () => {
      playlist.id = saved.result as number
      tracks.forEach((track, i) => (track.id = songIds[i]))
    }
  })

/** Changes details of a saved song, unless the song has been deleted. */
export const updateSong = (id: number, changes: Pick<Track, 'bpm' | 'shiftBpm'>): Promise<void> =>
  run('readwrite', (_, songs) => {
    const saved: IDBRequest<StoredSong | undefined> = songs.get(id)
    saved.onsuccess = () => {
      if (saved.result) songs.put({ ...saved.result, ...changes })
    }
    return () => undefined
  })

export const deletePlaylist = (id: number): Promise<void> =>
  run('readwrite', (playlists, songs) => {
    const previous: IDBRequest<StoredPlaylist | undefined> = playlists.get(id)
    previous.onsuccess = () => {
      for (const songId of previous.result?.songIds ?? []) songs.delete(songId)
      playlists.delete(id)
    }
    return () => undefined
  })
