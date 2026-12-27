import { useState } from 'react'
import { Bell, Copy, Settings } from 'lucide-react'
import { Field } from '../components/Field'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Kbd,
  Menu,
  Skeleton,
  SplitPaneDemo,
  Spinner,
  Tabs,
  Toast,
  Tooltip,
} from '../ui'

const swatches = [
  '--bg-app',
  '--bg-panel',
  '--bg-elevated',
  '--bg-sunken',
  '--bg-editor',
  '--border-strong',
  '--accent-solid',
  '--accent',
  '--success',
  '--warning',
  '--danger',
  '--info',
]

function Examples({ theme }: { theme: 'graphite' | 'paper' }) {
  const [enabled, setEnabled] = useState(false)
  const [tab, setTab] = useState('one')
  const [segment, setSegment] = useState('source')
  const [dialog, setDialog] = useState(false)
  return (
    <div className="theme-example" data-theme={theme}>
      <h2>{theme} theme</h2>
      <section className="kitchen-section" aria-labelledby={`${theme}-buttons`}>
        <h3 id={`${theme}-buttons`}>
          Buttons, icon buttons, tooltips, keyboard
        </h3>
        <div className="preview-row">
          <Button size="small">Small</Button>
          <Button>Medium</Button>
          <Button size="large">Large</Button>
          <Button tone="primary" disabled>
            Disabled
          </Button>
        </div>
        <div className="preview-row">
          <Button tone="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button tone="ghost">Ghost</Button>
          <Button tone="danger">Danger</Button>
          <Tooltip label="Copy selected item">
            {(description) => (
              <IconButton label="Copy" title="" {...description}>
                <Copy size={16} aria-hidden="true" />
              </IconButton>
            )}
          </Tooltip>
          <Kbd>Ctrl</Kbd>
          <Kbd>Enter</Kbd>
        </div>
      </section>
      <section className="kitchen-section">
        <h3>Color tokens</h3>
        <ul className="swatches">
          {swatches.map((token) => (
            <li key={token}>
              <span style={{ background: `var(${token})` }} />
              {token.slice(2)}
            </li>
          ))}
        </ul>
      </section>
      <section className="kitchen-section">
        <h3>Tabs, menu, dialog</h3>
        <Tabs
          label={`${theme} examples`}
          value={tab}
          onChange={setTab}
          items={[
            { value: 'one', label: 'One' },
            { value: 'two', label: 'Two' },
          ]}
          focusPanel
          panelClassName="kitchen-tab-panel"
        >
          {tab === 'one' ? 'First example panel.' : 'Second example panel.'}
        </Tabs>
        <Tabs
          variant="segmented"
          label={`${theme} segmented`}
          value={segment}
          onChange={setSegment}
          items={[
            { value: 'source', label: 'Source' },
            { value: 'history', label: 'History' },
          ]}
        >
          {segment === 'source' ? 'Source panel.' : 'History panel.'}
        </Tabs>
        <div className="preview-row">
          <Menu label="More">
            <Button>
              <Settings size={15} />
              Settings
            </Button>
            <Button>
              <Bell size={15} />
              Notifications
            </Button>
          </Menu>
          <Button onClick={() => setDialog(true)}>Open dialog</Button>
          <Dialog
            open={dialog}
            title={`${theme} dialog`}
            onClose={() => setDialog(false)}
          >
            <p>
              This dialog is keyboard discoverable and has a visible close
              action.
            </p>
          </Dialog>
        </div>
      </section>
      <section className="kitchen-section">
        <h3>Fields and states</h3>
        <div className="field-grid">
          <Field
            label={`${theme} slide title`}
            defaultValue="Electromagnetic Induction"
            hint="Required title."
          />
          <label className="field">
            <span>Depth</span>
            <select defaultValue="core">
              <option value="core">Core</option>
              <option value="deep-dive">Deep dive</option>
              <option value="appendix">Appendix</option>
            </select>
          </label>
          <label className="field-inline">
            <span>Autosave {enabled ? 'enabled' : 'disabled'}</span>
            <input
              className="switch"
              type="checkbox"
              role="switch"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />
          </label>
        </div>
      </section>
      <section className="kitchen-section">
        <h3>Badges, loading, empty state, split pane</h3>
        <div className="preview-row">
          <Badge tone="recorded">Ready</Badge>
          <Badge tone="stale">Stale</Badge>
          <Badge tone="available">Building</Badge>
          <Badge tone="failed">Failed</Badge>
          <Badge tone="complete">Completed</Badge>
          <Badge tone="verified">Verified</Badge>
          <Spinner label={`${theme} loading`} />
          <Skeleton />
        </div>
        <EmptyState
          title="No slides"
          detail="Create a text or video slide to continue."
          action={<Button tone="primary">New slide</Button>}
        />
        <SplitPaneDemo />
      </section>
      <section className="kitchen-section">
        <h3>Toast</h3>
        <Toast message={`${theme} theme toast: source saved`} />
      </section>
    </div>
  )
}

export function KitchenSink() {
  return (
    <div className="kitchen-page">
      <header className="kitchen-header">
        <div>
          <p className="eyebrow">Paper OS · Slide</p>
          <h1>Kitchen sink</h1>
        </div>
        <a className="button button-secondary" href="/">
          Welcome
        </a>
      </header>
      <aside className="mock-banner" role="status">
        MOCK MODE · No backend or rendering is connected
      </aside>
      <p className="kitchen-intro">
        All primitives are shown in both supported themes.
      </p>
      <div className="theme-grid">
        <Examples theme="graphite" />
        <Examples theme="paper" />
      </div>
    </div>
  )
}
