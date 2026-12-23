import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuditShell } from './AuditShell'
import { warmIllustrations } from './illustrations'
import { warmNameplateReader } from './mechanical/nameplate/warm'
import '../shared/tokens.css'
import './audit-shell.css'
import './jobs/jobs.css'
import './refinement.css'
import './shell.css'
import '../shared/touchEntry'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'

const root = document.getElementById('audit-root')
if (!root) throw new Error('The audit document is missing its root element.')
if (window.parent !== window && new URLSearchParams(window.location.search).has('floor-preview')) {
  void import('../layout-export/previewFrame').then(({ startPreviewFrame }) => startPreviewFrame(root))
} else {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Home Audit could not register the service worker.', error)
    })
  }
  warmIllustrations()
  warmNameplateReader()
  const repository = new IndexedDbAuditRepository()
  window.addEventListener('pagehide', (event) => { if (!event.persisted) repository.close() })
  createRoot(root).render(<StrictMode><AuditShell repository={repository} /></StrictMode>)
}
