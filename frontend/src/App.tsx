import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { KitchenSink } from './pages/KitchenSink'
import { Welcome } from './pages/Welcome'
import { Button, Spinner } from './ui'
import { useDocumentSession } from './features/documents/session'

const Workspace = lazy(async () => ({
  default: (await import('./components/Workspace')).Workspace,
}))
const Presenter = lazy(async () => ({
  default: (await import('./features/presenter')).Presenter,
}))
const PresenterView = lazy(async () => ({
  default: (await import('./features/presenter')).PresenterView,
}))

class ScreenBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error: error.message || 'Unexpected error.' }
  }

  render() {
    const { error } = this.state
    return error ? (
      <main className="error-banner" role="alert">
        Kernova Slides could not open this screen: {error}
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <a href="/">Return home</a>
      </main>
    ) : (
      this.props.children
    )
  }
}

function App() {
  useDocumentSession()
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  const screen =
    path === '/kitchen-sink' ? (
      <KitchenSink />
    ) : path === '/workspace' ? (
      <Workspace />
    ) : path === '/present' ? (
      <Presenter />
    ) : path === '/presenter-view' ? (
      <PresenterView />
    ) : (
      <Welcome />
    )
  return (
    <ScreenBoundary key={path}>
      <Suspense
        fallback={
          <main className="screen-fallback" aria-label="Loading screen">
            <Spinner />
            <span>Loading…</span>
          </main>
        }
      >
        {screen}
      </Suspense>
    </ScreenBoundary>
  )
}

export default App
