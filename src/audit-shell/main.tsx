import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuditShell } from './AuditShell'
import './audit-shell.css'

const root = document.getElementById('audit-root')
if (!root) throw new Error('The audit document is missing its root element.')
createRoot(root).render(<StrictMode><AuditShell /></StrictMode>)
