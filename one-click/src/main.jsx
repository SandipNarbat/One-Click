import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
// Inter font, bundled with the app so it works offline
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/inter/900.css'   // 800 + bold knob (100) = 900
import './theme.css'   // colours, font sizes, weights — the ONE place
import './styles/tableGrid.css'   // blank ruled rows under every main table
import './styles/appearance.css'  // top-bar / table-heading colour hooks
import './index.css'
import { CompanyProvider } from './components/CompanyContext';
import { initAppearance } from './theme/appearance';

// The shop's saved look: from this PC's cache at once, then from the server
initAppearance();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
     <CompanyProvider>
      <App />
     </CompanyProvider>
    </BrowserRouter>
  </React.StrictMode>
)