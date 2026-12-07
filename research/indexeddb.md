# IndexedDB and browser storage research

All sources accessed **2026-12-07**. The full URLs are in [README.md](README.md). Points marked *(summary)* come from the part of a long page that was read through a summary rather than verbatim.

## 1. Opening and upgrading (MDN, "Using IndexedDB")

- `indexedDB.open(name, version)` returns an `IDBOpenDBRequest`. *"Version numbers are integers"*, so non-integer values are rounded.
- *"onupgradeneeded is the only place where you can alter the structure of the database."*
- Changing a store's keyPath means deleting and recreating the store, which *"will delete the information in the object store!"*
- *(summary)* Set `db.onversionchange` to close the connection so another tab can upgrade. `onblocked` fires while other connections stay open.
- In private browsing, IndexedDB storage *"only lasts in-memory until the incognito session is closed."*

## 2. Stores, indexes, transactions

- `createObjectStore(name, { keyPath, autoIncrement })` and `createIndex(name, keyPath, { unique })`.
- Transaction modes are `readonly` (the default), `readwrite`, and `versionchange`. Transactions become inactive when control returns to the event loop with no pending requests.
- Errors bubble from the request to the transaction to the database. By default an error *"abort[s] the transaction in which it occurred"*.
- **Unverified:** the page doesn't cover storing `Blob` values. Blob round-tripping in IndexedDB will be checked in the Phase 3 spike on every target browser, including iOS Safari.

## 3. Deletion

| Operation | Behavior (MDN) |
|---|---|
| `IDBObjectStore.delete(keyOrRange)` | Removes one record or a key range. On success `result` is `undefined`. It can throw `ReadOnlyError`, `TransactionInactiveError`, `DataError` |
| `IDBObjectStore.clear()` | Removes *"all records from the object store"* and the matching index entries |
| `IDBFactory.deleteDatabase(name)` | Asynchronous. Other connections get `versionchange`. If they don't close, `blocked` fires and the deletion waits. Deleting a database that doesn't exist does not throw |

**Design:**
- **Delete one** removes the scan's metadata and all its images in **one readwrite transaction** across both stores, so it never leaves orphaned images behind.
- **Delete all** calls `clear()` on every store in one transaction.
- **Reset** calls `deleteDatabase` and handles `blocked` with a "close other tabs" message.

## 4. Quotas, eviction, persistence (MDN, "Storage quotas and eviction criteria")

- By default storage is **best-effort**. It *"persists as long as the origin is below its quota, the device has enough storage space, and the user doesn't choose to delete the data."*
- Persistent storage *"is only evicted … if the user chooses to."*
- **Chromium:** an origin can store up to 60% of total disk. **Firefox:** best-effort is capped at the smaller of 10% of disk or 10 GiB. **Safari 17+ / macOS 14+:** about 60% of disk for browser apps. Earlier Safari started at a 1 GiB quota.
- Under storage pressure, browsers evict by **LRU**, skipping persistent origins. Eviction removes all of an origin's data at once.
- **Safari 7-day rule:** with tracking prevention on, *"If an origin has no user interaction … in the last seven days of browser use, its data created from script will be deleted."* web.dev adds that this *"does not apply to installed PWAs."*
- Going over quota *"fails with a QuotaExceededError exception."* web.dev: for IndexedDB this shows up in the transaction's `onabort` as `event.target.error.name`.
- `navigator.storage.persist()` resolves to `true` or `false`, and the browser *"may or may not honor the request"*. It needs a secure context and is **not available in workers**. Firefox prompts the user; Chromium and Safari decide automatically.
- `navigator.storage.estimate()` gives `usage`/`quota`, which *"are not exact"*.
- web.dev's quota figures (Firefox 50% of free space, Safari about 1 GB) **disagree** with MDN. We go with MDN, the more recently maintained reference, and show users the live `estimate()` instead of fixed numbers.

## 5. Proposed schema (design)

Database `pathfinder-vision`, version 1:

| Store | keyPath | Indexes | Contents |
|---|---|---|---|
| `scans` | `id` (UUID) | `createdAt`, `docType` | Metadata: timestamps, doc type preset, corners (auto and final), detection method (auto/manual), processing settings, quality report, app and OpenCV version, image IDs |
| `images` | `id` (UUID) | `scanId` | `{ scanId, kind: 'original' \| 'processed' \| 'thumbnail', mime, width, height, blob }` |
| `settings` | `key` | none | User preferences (for example, whether to keep originals) |

Splitting metadata from the image blobs lets the history list load quickly without reading large blobs.

## 6. User-facing storage explanation (to include in the UI)

- Scans are saved **only in this browser on this device**. They are not uploaded or synced.
- Clearing browser data, private or incognito mode, uninstalling the browser, or the browser freeing space can erase them.
- On Safari, data may be removed after 7 days without visiting the site, unless the app is installed to the home screen.
- Show the live usage and quota from `estimate()` as approximate.
- If `persist()` returns `false`, say so plainly.
