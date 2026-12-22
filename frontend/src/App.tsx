import { KitchenSink } from './pages/KitchenSink'
import { Workspace } from './components/Workspace'

function App() {
  if (window.location.pathname === '/kitchen-sink') {
    return <KitchenSink />
  }
  return <Workspace />
}

export default App
