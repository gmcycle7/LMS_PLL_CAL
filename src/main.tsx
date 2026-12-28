import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import './styles/fonts.css'
import './styles/global.css'
import './styles/print'
import App from './app/App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Service worker（回訪加速與離線閱讀）：只在 production build 註冊，dev server 與測試完全不載入；等 load 之後再動態載入，不影響首屏
if (import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void import('./app/swRegister').then((m) => m.startServiceWorker())
  })
}
