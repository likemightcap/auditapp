import { storageMessage } from './jobDetails'

export function StorageNotice({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <div className="audit-storage-notice" role="alert">
    <div><h2>Unable to load audit data</h2><p>{storageMessage(error)}</p>
      <p>No records were changed. This is not an empty job list.</p></div>
    <button className="audit-button audit-button-secondary" type="button" onClick={onRetry}>Retry</button>
  </div>
}
