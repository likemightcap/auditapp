import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuditShell } from '../../src/audit-shell/AuditShell'
import { testRepository } from './auditJobs.repository'
import '../../src/audit-shell/audit-shell.css'
import '../../src/audit-shell/jobs/jobs.css'

const root = document.getElementById('audit-root')
if (!root) throw new Error('Missing isolated test root.')
createRoot(root).render(<StrictMode><AuditShell repository={testRepository} /></StrictMode>)
