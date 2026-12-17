import { StrictMode, Component, lazy, Suspense } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

// The classic dashboard and the new view are separate downloads, so neither loads the other's styles.
const isClassic = /^\/classic(\/|$)/.test(window.location.pathname)
const App = isClassic ? lazy(() => import('./App.tsx')) : lazy(() => import('./next/NextEntry.tsx'))

// Shows a short message instead of a blank page if rendering throws (for example on an unexpected
// API response), and logs the error for debugging. Styled inline because either view may have failed.
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('solgov dashboard render error', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    const button = { padding: '8px 14px', border: '1px solid currentColor', background: 'none', color: 'inherit', font: 'inherit', textDecoration: 'none', cursor: 'pointer' }
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, colorScheme: 'light dark', background: 'Canvas', color: 'CanvasText', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ maxWidth: 440 }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>solgov could not display this page</h1>
          <p style={{ fontSize: 15, lineHeight: 1.5, margin: '0 0 16px' }}>Something in the data could not be rendered. Reloading usually fixes it. The raw data remains available through the API.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 15 }}>
            <button type="button" onClick={() => window.location.reload()} style={button}>Reload</button>
            <a href="/api-docs.html" style={button}>API reference</a>
          </div>
        </div>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={null}>
        <App />
      </Suspense>
    </ErrorBoundary>
  </StrictMode>,
)
