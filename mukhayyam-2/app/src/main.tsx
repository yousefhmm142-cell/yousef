import '@fontsource/almarai/400.css'
import '@fontsource/almarai/700.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/ui.css'
import './styles/shell.css'
import './styles/pages.css'
import './styles/forms.css'
import './styles/generation.css'
import './styles/distribution.css'
import './styles/tasks.css'
import './styles/watches.css'
import './styles/attendance.css'
import './styles/reports-base.css'
import './styles/readings.css'
import './styles/seals.css'
import './styles/print.css'
import './styles/fx.css'
import './styles/shell2.css'
import './styles/home2.css'
import './styles/seals-night.css'
// Last: what phones and weak devices switch off.
import './styles/perf.css'

import { AppErrorBoundary } from './ui/AppErrorBoundary'
import { startErrorCapture } from './lib/clientErrors'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { router } from './app/router'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './ui/Toast'
import { ConfirmProvider } from './ui/Confirm'
import { isDemo } from './config'
import { startUpdateChecks } from './app/update'
import { startSealQueue } from './features/seals/repo'
import { startActions } from './data/actions'

// Ask the browser to keep this device's copy (sheets not sent yet) even when the phone runs short
// of space; without it, a full phone may clear site data.
if (!isDemo) void navigator.storage?.persist?.().catch(() => undefined)

startErrorCapture()
startUpdateChecks()
startSealQueue()
startActions()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary><AuthProvider>
      <ToastProvider>
        <ConfirmProvider>
          <RouterProvider router={router} />
        </ConfirmProvider>
      </ToastProvider>
    </AuthProvider></AppErrorBoundary>
  </StrictMode>,
)
