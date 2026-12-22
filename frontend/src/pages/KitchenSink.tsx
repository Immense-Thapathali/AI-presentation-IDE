import { useState } from 'react'
import { Button } from '../components/Button'
import { Field } from '../components/Field'

export function KitchenSink() {
  const [enabled, setEnabled] = useState(false)
  return (
    <div className="kitchen-page">
      <header className="kitchen-header">
        <div>
          <p className="eyebrow">SlideForge F0</p>
          <h1>Kitchen sink</h1>
        </div>
        <a className="button button-secondary" href="/">Back to workspace</a>
      </header>
      <aside className="mock-banner" role="status">MOCK MODE · No backend or rendering is connected</aside>

      <section className="kitchen-section" aria-labelledby="buttons-heading">
        <h2 id="buttons-heading">Buttons</h2>
        <div className="preview-row">
          <Button tone="primary">Primary action</Button>
          <Button>Secondary action</Button>
          <Button tone="danger">Danger action</Button>
          <Button size="small">Small</Button>
        </div>
      </section>

      <section className="kitchen-section" aria-labelledby="fields-heading">
        <h2 id="fields-heading">Fields</h2>
        <div className="field-grid">
          <Field label="Slide title" defaultValue="Electromagnetic Induction" hint="Contract title, 1 character minimum." />
          <label className="field">
            <span>Slide depth</span>
            <select defaultValue="core">
              <option value="core">Core</option>
              <option value="deep-dive">Deep dive</option>
              <option value="appendix">Appendix</option>
            </select>
          </label>
          <label className="field">
            <span>Enabled</span>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            <small>{enabled ? 'Enabled' : 'Disabled'} (accessible native control)</small>
          </label>
        </div>
      </section>

      <section className="kitchen-section" aria-labelledby="states-heading">
        <h2 id="states-heading">States</h2>
        <div className="preview-row">
          <span className="badge badge-ready">Ready</span>
          <span className="badge badge-stale">Stale</span>
          <span className="badge badge-building">Building</span>
          <span className="badge badge-failed">Failed</span>
        </div>
      </section>

      <section className="kitchen-section" aria-labelledby="tokens-heading">
        <h2 id="tokens-heading">Color tokens</h2>
        <div className="token-grid">
          {['canvas', 'surface', 'surface-raised', 'primary', 'success', 'warning', 'danger', 'text'].map((token) => (
            <div className="token" key={token}>
              <span className={`swatch swatch-${token}`} />
              <code>--color-{token}</code>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
