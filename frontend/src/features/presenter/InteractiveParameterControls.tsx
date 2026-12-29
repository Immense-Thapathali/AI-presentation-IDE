import type {
  InteractiveParameterDeclarations,
  InteractiveValues,
} from './interactiveRuntime'

export function InteractiveParameterControls({
  declarations,
  values,
  onChange,
}: {
  declarations: InteractiveParameterDeclarations
  values: InteractiveValues
  onChange: (name: string, value: number | boolean | string) => void
}) {
  const entries = Object.entries(declarations)
  if (entries.length === 0) return null

  return (
    <fieldset className="presenter-interactive-controls">
      <legend>Interactive controls</legend>
      {entries.map(([name, declaration]) => {
        const value = values[name] ?? declaration.default
        if (declaration.type === 'number') {
          return (
            <label key={name}>
              <span>{name}</span>
              <input
                type="range"
                min={declaration.min}
                max={declaration.max}
                step="any"
                aria-label={name}
                value={Number(value)}
                onChange={(event) => onChange(name, Number(event.target.value))}
              />
              <output>{String(value)}</output>
            </label>
          )
        }
        if (declaration.type === 'boolean') {
          return (
            <label key={name}>
              <input
                type="checkbox"
                aria-label={name}
                checked={Boolean(value)}
                onChange={(event) => onChange(name, event.target.checked)}
              />
              <span>{name}</span>
            </label>
          )
        }
        return (
          <label key={name}>
            <span>{name}</span>
            <select
              aria-label={name}
              value={String(value)}
              onChange={(event) => onChange(name, event.target.value)}
            >
              {declaration.options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )
      })}
    </fieldset>
  )
}
