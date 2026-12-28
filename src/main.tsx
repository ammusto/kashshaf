import React from 'react'
import ReactDOM from 'react-dom/client'
import { restoreLanguage } from './i18n'
import { restoreFontSizes } from './utils/fontSizes'
import App from './App'
import { OperatingModeProvider } from './contexts/OperatingModeContext'
import { SearchTabsProvider } from './contexts/SearchTabsContext'
import { SearchFormProvider } from './contexts/SearchFormContext'
import '@fontsource-variable/geist'
import './styles/index.css'

// The desktop app's saved language, from settings.db.
void restoreLanguage()
// The saved text sizes (Settings > Display).
void restoreFontSizes()

// OperatingModeProvider is at the top to provide API
// BooksProvider is now inside App because it needs the API from OperatingModeContext
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OperatingModeProvider>
      <SearchTabsProvider>
      <SearchFormProvider>
        <App />
      </SearchFormProvider>
      </SearchTabsProvider>
    </OperatingModeProvider>
  </React.StrictMode>,
)
