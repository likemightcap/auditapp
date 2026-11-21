import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuditShell } from './AuditShell'
import './audit-shell.css'
import './jobs/jobs.css'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'

const root = document.getElementById('audit-root')
if (!root) throw new Error('The audit document is missing its root element.')
if (window.parent !== window && new URLSearchParams(window.location.search).has('floor-preview')) {
  void import('../layout-export/previewFrame').then(({ startPreviewFrame }) => startPreviewFrame(root))
} else {
  const repository = new IndexedDbAuditRepository()
  window.addEventListener('pagehide', (event) => { if (!event.persisted) repository.close() })
  createRoot(root).render(<StrictMode><AuditShell repository={repository} /></StrictMode>)
}
