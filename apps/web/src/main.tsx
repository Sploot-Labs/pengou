import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './theme/fonts.css'
// Pose le schéma de couleur choisi sur <html> avant le premier rendu.
import './theme/scheme'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
