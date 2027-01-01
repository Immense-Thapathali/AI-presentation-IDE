const parameterName = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/
const reservedNames = new Set(['__proto__', 'constructor', 'prototype'])

export type InteractiveValues = Record<string, number | boolean | string>
export type InteractiveRenderer = 'canvas' | 'webgl'
export type InteractiveCamera = {
  position: [number, number, number]
  target: [number, number, number]
}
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

export function interactiveRenderer(metadataText: string): InteractiveRenderer {
  let metadata: unknown
  try {
    metadata = JSON.parse(metadataText)
  } catch {
    throw new Error('Slide metadata is not valid JSON.')
  }
  if (!isRecord(metadata))
    throw new Error('Interactive slide metadata is invalid.')
  const renderer =
    metadata.renderer === undefined ? 'canvas' : metadata.renderer
  if (renderer !== 'canvas' && renderer !== 'webgl') {
    throw new Error('Interactive slide renderer must be canvas or webgl.')
  }
  return renderer
}

export function parseInteractiveCamera(
  value: unknown,
): InteractiveCamera | null {
  if (!isRecord(value)) return null
  const vector = (input: unknown): [number, number, number] | null => {
    if (!Array.isArray(input) || input.length !== 3) return null
    const [x, y, z] = input
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof z !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      Math.abs(x) > 1_000_000 ||
      Math.abs(y) > 1_000_000 ||
      Math.abs(z) > 1_000_000
    ) {
      return null
    }
    return [x, y, z]
  }
  const position = vector(value.position)
  const target = vector(value.target)
  return position && target ? { position, target } : null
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

export async function buildInteractiveSrcDoc(
  source: string,
  renderer: InteractiveRenderer = 'canvas',
) {
  const sourceLiteral = scriptLiteral(source)
  const isWebgl = renderer === 'webgl'
  const { threeModuleSource } = isWebgl
    ? await import('./threeSources')
    : { threeModuleSource: '' }
  const threeModuleLiteral = isWebgl ? scriptLiteral(threeModuleSource) : "''"
  const policy = [
    "default-src 'none'",
    isWebgl ? "script-src 'unsafe-inline' blob:" : "script-src 'unsafe-inline'",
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
<style>html,body{width:100%;height:100%;margin:0;overflow:hidden}canvas{width:100%;height:100%;display:block;touch-action:none}</style></head>
<body><canvas aria-label="Interactive slide canvas"></canvas><script>
(() => {
  const source = ${sourceLiteral};
  const renderer = ${JSON.stringify(renderer)};
  const threeModuleSource = ${threeModuleLiteral};
  const canvas = document.querySelector('canvas');
  const send = (type, message) => parent.postMessage({ type, message }, '*');
  let worker = null;
  let initializationTimer = 0;
  let workerUrl = '';
  let reported = false;
  const releaseModuleUrls = () => {
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    workerUrl = '';
  };
  const report = (message) => {
    if (reported) return;
    reported = true;
    if (worker) worker.terminate();
    releaseModuleUrls();
    send('interactive-error', String(message).slice(0, 4000));
  };
  const validCamera = (camera) => camera && typeof camera === 'object' &&
    ['position', 'target'].every((key) => Array.isArray(camera[key]) &&
      camera[key].length === 3 && camera[key].every((value) =>
        typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1000000));
  window.onerror = (_message, _file, _line, _column, error) => {
    report(error?.stack || _message || 'Interactive frame failed.');
  };
  window.addEventListener('securitypolicyviolation', (event) => {
    report(\`Interactive frame blocked by CSP: \${event.violatedDirective} (\${event.blockedURI})\`);
  });
  window.onunhandledrejection = (event) => {
    report(event.reason?.stack || event.reason?.message || event.reason);
  };
  // Keyboard focus stays in this frame after a click, so hand the show's
  // shortcut keys back to it.
  for (const type of ['keydown', 'keyup']) {
    document.addEventListener(type, (event) => {
      if (!event.isTrusted) return;
      // Pen and laser shortcuts must not open the print dialog or address bar.
      if ((event.ctrlKey || event.metaKey) &&
          ['p', 'l'].includes(event.key.toLowerCase())) event.preventDefault();
      parent.postMessage({
        type: 'interactive-key',
        event: type,
        key: String(event.key).slice(0, 16),
        repeat: event.repeat,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
      }, '*');
    });
  }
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
    if (event.data.type === 'interactive-camera') {
      if (worker && validCamera(event.data.camera)) {
        worker.postMessage({ type: 'camera', camera: event.data.camera });
      }
      return;
    }
    if (event.data.type === 'interactive-reset-view') {
      worker?.postMessage({ type: 'reset-view' });
      return;
    }
    if (event.data.type === 'interactive-dispose') {
      worker?.postMessage({ type: 'dispose' });
      return;
    }
    if (event.data.type !== 'interactive-init' || worker ||
        !validValues(event.data.parameters)) return;
    if (!canvas || typeof canvas.transferControlToOffscreen !== 'function') {
      report('This browser does not support isolated Canvas rendering.');
      return;
    }
    const bounds = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    canvas.width = width;
    canvas.height = height;
    const workerSource = \`
 \${renderer === 'webgl' ? threeModuleSource : ''}
const rendererMode = \${JSON.stringify(renderer)};
let canvas = null;
let ctx = null;
let parameters = Object.create(null);
let visible = true;
let nextFrameId = 0;
const pendingFrames = new Map();
const scheduleFrame = (id, frame) => {
  if (!visible || frame.timer !== null) return;
  frame.timer = setTimeout(() => {
    if (!pendingFrames.has(id) || !visible) return;
    pendingFrames.delete(id);
    try { frame.callback(performance.now()); } catch (error) { reportError(error); }
  }, 16);
};
const requestAnimationFrame = (callback) => {
  const id = ++nextFrameId;
  const frame = { callback, timer: null };
  pendingFrames.set(id, frame);
  scheduleFrame(id, frame);
  return id;
};
const cancelAnimationFrame = (id) => {
  const frame = pendingFrames.get(id);
  if (!frame) return;
  if (frame.timer !== null) clearTimeout(frame.timer);
  pendingFrames.delete(id);
};
const reportError = (error) => self.postMessage({ type: 'error', message: error?.stack || error?.message || error });
const invoke = (name, value) => {
  try {
    if (typeof self[name] === 'function') self[name](value);
  } catch (error) {
    reportError(error);
  }
};
const setVisible = (value) => {
  visible = value;
  for (const [id, frame] of pendingFrames) {
    if (!visible && frame.timer !== null) {
      clearTimeout(frame.timer);
      frame.timer = null;
    } else {
      scheduleFrame(id, frame);
    }
  }
  invoke('onVisibilityChanged', visible);
};
const validCamera = (camera) => camera && typeof camera === 'object' &&
  ['position', 'target'].every((key) => Array.isArray(camera[key]) &&
    camera[key].length === 3 && camera[key].every((value) =>
      typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1000000));
self.addEventListener('error', (event) => { reportError(event.error || event.message); event.preventDefault(); });
self.addEventListener('unhandledrejection', (event) => reportError(event.reason));
self.addEventListener('message', (event) => {
  if (event.data?.type === 'init') {
    canvas = event.data.canvas;
    ctx = rendererMode === 'webgl' ? null : canvas.getContext('2d');
    parameters = Object.freeze(event.data.parameters);
    if (rendererMode !== 'webgl' && !ctx) { reportError('Canvas 2D context is unavailable.'); return; }
    try {
      const startSlide = () => { \${source} };
      startSlide();
      invoke('onResize', { width: canvas.width, height: canvas.height });
      self.postMessage({ type: 'ready' });
    } catch (error) {
      reportError(error);
    }
  } else if (event.data?.type === 'parameters' && event.data.parameters) {
    parameters = Object.freeze(event.data.parameters);
    invoke('onParametersChanged', parameters);
  } else if (event.data?.type === 'camera' && validCamera(event.data.camera)) {
    invoke('onCameraChanged', event.data.camera);
  } else if (event.data?.type === 'input' && event.data.input) {
    invoke('onInput', event.data.input);
  } else if (event.data?.type === 'resize' &&
      Number.isFinite(event.data.width) && Number.isFinite(event.data.height)) {
    const width = Math.max(1, Math.min(8192, Math.floor(event.data.width)));
    const height = Math.max(1, Math.min(8192, Math.floor(event.data.height)));
    // Resizing erases the canvas, so only do it when the slide can redraw.
    const redraw = typeof self.onResize === 'function' ? 'onResize'
      : typeof self.onParametersChanged === 'function' ? 'onParametersChanged' : '';
    if (!redraw || (width === canvas.width && height === canvas.height)) return;
    canvas.width = width;
    canvas.height = height;
    invoke(redraw, redraw === 'onResize' ? { width, height } : parameters);
  } else if (event.data?.type === 'visibility' && typeof event.data.visible === 'boolean') {
    setVisible(event.data.visible);
  } else if (event.data?.type === 'reset-view') {
    invoke('onResetView');
  } else if (event.data?.type === 'dispose') {
    invoke('onDispose');
    for (const frame of pendingFrames.values()) {
      if (frame.timer !== null) clearTimeout(frame.timer);
    }
    pendingFrames.clear();
    close();
  }
});
\`;
    workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    worker = new Worker(workerUrl, { type: 'classic' });
    worker.onmessage = (message) => {
      if (message.data?.type === 'ready') {
        clearTimeout(initializationTimer);
        releaseModuleUrls();
        send('interactive-ready', '');
      } else if (message.data?.type === 'error') {
        report(message.data.message);
      } else if (message.data?.type === 'camera' && validCamera(message.data.camera)) {
        parent.postMessage({ type: 'interactive-camera', camera: message.data.camera }, '*');
      }
    };
    worker.onerror = (error) => report(
      error.message || error.error?.stack || error.error?.message ||
      (error.filename ? \`Interactive worker failed to load: \${error.filename}\` : 'Interactive script failed.'),
    );
    initializationTimer = setTimeout(() => {
      if (!reported) report('Interactive script did not finish initializing in time.');
    }, renderer === 'webgl' ? 20_000 : 5_000);
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ type: 'visibility', visible: document.visibilityState === 'visible' });
    worker.postMessage(
      { type: 'init', canvas: offscreen, parameters: event.data.parameters },
      [offscreen],
    );
    const sendInput = (input) => worker?.postMessage({ type: 'input', input });
    canvas.addEventListener('pointerdown', (input) => {
      canvas.setPointerCapture(input.pointerId);
      const rect = canvas.getBoundingClientRect();
      sendInput({
        name: 'pointerdown',
        pointerId: input.pointerId,
        x: (input.clientX - rect.left) / Math.max(1, rect.width),
        y: (input.clientY - rect.top) / Math.max(1, rect.height),
      });
    });
    canvas.addEventListener('pointermove', (input) => {
      const rect = canvas.getBoundingClientRect();
      sendInput({
        name: 'pointermove',
        pointerId: input.pointerId,
        x: (input.clientX - rect.left) / Math.max(1, rect.width),
        y: (input.clientY - rect.top) / Math.max(1, rect.height),
      });
    });
    for (const name of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(name, (input) => {
        sendInput({ name, pointerId: input.pointerId });
      });
    }
    canvas.addEventListener('wheel', (input) => {
      input.preventDefault();
      sendInput({ name: 'wheel', deltaY: input.deltaY });
    }, { passive: false });
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      worker?.postMessage({
        type: 'resize',
        width: Math.max(1, Math.round(rect.width * pixelRatio)),
        height: Math.max(1, Math.round(rect.height * pixelRatio)),
      });
    };
    let intersectsViewport = true;
    const reportVisibility = () => {
      worker?.postMessage({
        type: 'visibility',
        visible: intersectsViewport && document.visibilityState === 'visible',
      });
    };
    if (typeof IntersectionObserver !== 'undefined') {
      const visibility = new IntersectionObserver(([entry]) => {
        intersectsViewport = Boolean(entry?.isIntersecting);
        reportVisibility();
      });
      visibility.observe(canvas);
    }
    document.addEventListener('visibilitychange', reportVisibility);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }
    window.addEventListener('pagehide', () => worker?.postMessage({ type: 'dispose' }), { once: true });
    resize();
  });
})();
</script></body></html>`
}
