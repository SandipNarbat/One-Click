import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import { CompanyProvider } from './components/CompanyContext';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
     <CompanyProvider>
      <App />
     </CompanyProvider>
    </BrowserRouter>
  </React.StrictMode>
)