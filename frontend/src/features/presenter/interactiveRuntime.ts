const parameterName = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/
const reservedNames = new Set(['__proto__', 'constructor', 'prototype'])

export type InteractiveValues = Record<string, number | boolean | string>
export type InteractiveParameterDeclaration =
  | { type: 'number'; default: number; min: number; max: number }
  | { type: 'boolean'; default: boolean }
  | { type: 'select'; default: string; options: string[] }
export type InteractiveParameterDeclarations = Record<
  string,
  InteractiveParameterDeclaration
>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function interactiveParameterDeclarations(
  metadataText: string,
): InteractiveParameterDeclarations {
  let metadata: unknown
  try {
    metadata = JSON.parse(metadataText)
  } catch {
    throw new Error('Slide metadata is not valid JSON.')
  }
  if (!isRecord(metadata)) throw new Error('Slide metadata is invalid.')
  const declarations = metadata.parameters ?? {}
  if (!isRecord(declarations))
    throw new Error('Interactive slide parameters are invalid.')
  const entries = Object.entries(declarations)
  if (entries.length > 64) throw new Error('Too many slide parameters.')
  const parsed: InteractiveParameterDeclarations = Object.create(
    null,
  ) as InteractiveParameterDeclarations

  for (const [name, raw] of entries) {
    if (
      !parameterName.test(name) ||
      reservedNames.has(name) ||
      !isRecord(raw)
    ) {
      throw new Error(`Invalid interactive parameter name: ${name}.`)
    }
    if (raw.type === 'number') {
      const { default: value, min, max } = raw
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        typeof min !== 'number' ||
        !Number.isFinite(min) ||
        typeof max !== 'number' ||
        !Number.isFinite(max) ||
        Math.abs(value) > 1_000_000_000_000 ||
        Math.abs(min) > 1_000_000_000_000 ||
        Math.abs(max) > 1_000_000_000_000 ||
        min > max ||
        min > value ||
        value > max
      ) {
        throw new Error(`Invalid numeric declaration for ${name}.`)
      }
      parsed[name] = { type: 'number', default: value, min, max }
    } else if (raw.type === 'boolean') {
      if (typeof raw.default !== 'boolean') {
        throw new Error(`Invalid boolean declaration for ${name}.`)
      }
      parsed[name] = { type: 'boolean', default: raw.default }
    } else if (raw.type === 'select') {
      const { default: value, options } = raw
      if (
        typeof value !== 'string' ||
        !Array.isArray(options) ||
        options.length < 1 ||
        options.length > 64 ||
        options.some(
          (option) =>
            typeof option !== 'string' ||
            option.length < 1 ||
            option.length > 128,
        ) ||
        new Set(options).size !== options.length ||
        !options.includes(value)
      ) {
        throw new Error(`Invalid select declaration for ${name}.`)
      }
      parsed[name] = { type: 'select', default: value, options }
    } else {
      throw new Error(`Unsupported declaration for ${name}.`)
    }
  }
  return parsed
}

export function interactiveParameterDefaults(
  declarations: InteractiveParameterDeclarations,
): InteractiveValues {
  const values: InteractiveValues = Object.create(null) as InteractiveValues
  for (const [name, declaration] of Object.entries(declarations)) {
    values[name] = declaration.default
  }
  return values
}

export function interactiveParameterValues(metadataText: string) {
  return interactiveParameterDefaults(
    interactiveParameterDeclarations(metadataText),
  )
}

export function updateInteractiveParameterValues(
  declarations: InteractiveParameterDeclarations,
  current: InteractiveValues,
  proposed: unknown,
): InteractiveValues {
  if (!isRecord(proposed) || Object.keys(proposed).length > 64) {
    throw new Error('Interactive parameter values are invalid.')
  }
  const updated = Object.assign(
    Object.create(null) as InteractiveValues,
    current,
  )
  for (const [name, value] of Object.entries(proposed)) {
    const declaration = declarations[name]
    if (!declaration) throw new Error(`Unknown interactive parameter: ${name}.`)
    if (declaration.type === 'number') {
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value < declaration.min ||
        value > declaration.max
      ) {
        throw new Error(`Invalid value for interactive parameter: ${name}.`)
      }
      updated[name] = value
    } else if (declaration.type === 'boolean') {
      if (typeof value !== 'boolean') {
        throw new Error(`Invalid value for interactive parameter: ${name}.`)
      }
      updated[name] = value
    } else {
      if (typeof value !== 'string' || !declaration.options.includes(value)) {
        throw new Error(`Invalid value for interactive parameter: ${name}.`)
      }
      updated[name] = value
    }
  }
  return updated
}

const scriptLiteral = (value: string) =>
  JSON.stringify(value).replaceAll('<', '\\u003c')

export function buildInteractiveSrcDoc(source: string) {
  const sourceLiteral = scriptLiteral(source)
  const policy = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    'worker-src blob:',
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    "connect-src 'none'",
    'font-src data:',
    'media-src data: blob:',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join('; ')
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<style>html,body{width:100%;height:100%;margin:0;overflow:hidden}canvas{width:100%;height:100%;display:block}</style></head>
<body><canvas aria-label="Interactive slide canvas"></canvas><script>
(() => {
  const source = ${sourceLiteral};
  const canvas = document.querySelector('canvas');
  const send = (type, message) => parent.postMessage({ type, message }, '*');
  let worker = null;
  let initializationTimer = 0;
  let reported = false;
  const report = (message) => {
    if (reported) return;
    reported = true;
    if (worker) worker.terminate();
    send('interactive-error', String(message).slice(0, 4000));
  };
  window.onerror = (_message, _file, _line, _column, error) => {
    report(error?.stack || _message || 'Interactive frame failed.');
  };
  window.onunhandledrejection = (event) => {
    report(event.reason?.stack || event.reason?.message || event.reason);
  };
  const validValues = (value) => value && typeof value === 'object' &&
    !Array.isArray(value) && Object.keys(value).length <= 64 &&
    Object.entries(value).every(([key, item]) =>
      /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(key) &&
      !['__proto__', 'constructor', 'prototype'].includes(key) &&
      ['string', 'number', 'boolean'].includes(typeof item) &&
      (typeof item !== 'number' || Number.isFinite(item))
    );
  window.addEventListener('message', (event) => {
    if (event.source !== parent || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'interactive-parameters') {
      if (worker && validValues(event.data.parameters)) {
        worker.postMessage({ type: 'parameters', parameters: event.data.parameters });
      }
      return;
    }
    if (event.data.type !== 'interactive-init' || worker ||
        !validValues(event.data.parameters)) return;
    if (!canvas || typeof canvas.transferControlToOffscreen !== 'function') {
      report('This browser does not support isolated Canvas rendering.');
      return;
    }
    const workerSource = \`
let canvas;
let ctx;
let parameters = Object.create(null);
const requestAnimationFrame = (callback) => setTimeout(() => callback(performance.now()), 16);
const cancelAnimationFrame = (timer) => clearTimeout(timer);
const reportError = (error) => self.postMessage({ type: 'error', message: error?.stack || error?.message || error });
self.addEventListener('error', (event) => { reportError(event.error || event.message); event.preventDefault(); });
self.addEventListener('unhandledrejection', (event) => reportError(event.reason));
self.addEventListener('message', (event) => {
  if (event.data?.type === 'init') {
    canvas = event.data.canvas;
    ctx = canvas.getContext('2d');
    parameters = Object.freeze(event.data.parameters);
    if (!ctx) { reportError('Canvas 2D context is unavailable.'); return; }
    try {
      const startSlide = () => { \${source} };
      startSlide();
      self.postMessage({ type: 'ready' });
    } catch (error) {
      reportError(error);
    }
  } else if (event.data?.type === 'parameters' && event.data.parameters) {
    parameters = Object.freeze(event.data.parameters);
    try {
      if (typeof self.onParametersChanged === 'function') self.onParametersChanged(parameters);
    } catch (error) {
      reportError(error);
    }
  }
});
\`;
    const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    worker = new Worker(workerUrl);
    URL.revokeObjectURL(workerUrl);
    worker.onmessage = (message) => {
      if (message.data?.type === 'ready') {
        clearTimeout(initializationTimer);
        send('interactive-ready', '');
      } else if (message.data?.type === 'error') {
        report(message.data.message);
      }
    };
    worker.onerror = (error) => report(error.message || 'Interactive script failed.');
    initializationTimer = setTimeout(() => {
      if (!reported) report('Interactive script did not finish initializing within five seconds.');
    }, 5000);
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage(
      { type: 'init', canvas: offscreen, parameters: event.data.parameters },
      [offscreen],
    );
  });
})();
</script></body></html>`
}
