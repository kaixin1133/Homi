import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppRouter } from './routes/AppRouter'
import { AuthProvider } from './auth'
import { HouseholdProvider } from './household'
import './styles/index.css'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element #root not found in index.html')
}

createRoot(rootElement).render(
  <StrictMode>
    <AuthProvider>
      <HouseholdProvider>
        <AppRouter />
      </HouseholdProvider>
    </AuthProvider>
  </StrictMode>,
)
