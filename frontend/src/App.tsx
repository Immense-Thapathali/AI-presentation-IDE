import { useEffect, useState } from 'react'
import { KitchenSink } from './pages/KitchenSink'
import { Welcome } from './pages/Welcome'
import { Workspace } from './components/Workspace'

function App() {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  if (path === '/kitchen-sink') return <KitchenSink />
  if (path === '/workspace') return <Workspace />
  return <Welcome />
}

export default App
