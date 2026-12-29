import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import type {
  InteractiveParameter,
  InteractiveRenderer,
} from "../core/model.js";
import { ProjectError } from "../core/errors.js";
import type { Browser } from "playwright-core";
import type { PreviewFrame } from "./preview.js";

const MAX_SOURCE_BYTES = 512 * 1024;
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
const MAX_RENDER_MS = 5_000;
const WIDTH = 960;
const HEIGHT = 540;
let runtimeAvailable: Promise<boolean> | undefined;
let runtimeFailure: string | null = null;
let threeSources: Promise<string> | undefined;

export interface InteractivePreview {
  frame: PreviewFrame;
  errors: string[];
  parameters: Record<string, number | boolean | string>;
  usedFallback: boolean;
}

export function interactivePreviewAvailable(): Promise<boolean> {
  if (process.getuid?.() === 0) {
    runtimeFailure =
      "Chromium sandboxing is unavailable when the MCP server runs as root.";
    return Promise.resolve(false);
  }
  runtimeAvailable ??= chromium
    .launch({ headless: true, chromiumSandbox: true, timeout: 5_000 })
    .then(async (browser) => {
      await browser.close();
      return true;
    })
    .catch((error: unknown) => {
      runtimeFailure =
        error instanceof Error ? error.message : "Chromium could not start.";
      return false;
    });
  return runtimeAvailable;
}

export function interactivePreviewFailure(): string | null {
  return runtimeFailure;
}

export async function renderInteractivePreview(
  source: string,
  declarations: Record<string, InteractiveParameter>,
  overrides: Record<string, number | boolean | string> | undefined,
  fallback: Uint8Array,
  renderer: InteractiveRenderer = "canvas",
): Promise<InteractivePreview> {
  if (!(await interactivePreviewAvailable())) {
    throw new ProjectError(
      "PREVIEW_UNAVAILABLE",
      process.getuid?.() === 0
        ? "Interactive MCP preview refuses to disable Chromium sandboxing when run as root. Run the MCP server as an unprivileged user."
        : "Interactive MCP preview needs a working Playwright Chromium runtime. Install it with `npx playwright-core install chromium` and restart the MCP server.",
    );
  }
  if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) {
    throw new ProjectError(
      "PREVIEW_LIMIT",
      "Interactive slide source exceeds the 512 KiB preview limit.",
    );
  }
  if (
    fallback.byteLength < 8 ||
    !Buffer.from(fallback)
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    throw new ProjectError(
      "PREVIEW_FAILED",
      "The interactive slide fallback is not a valid PNG.",
    );
  }
  const parameters = validatedParameters(declarations, overrides);
  const localThree =
    renderer === "webgl" ? await localThreeSources() : undefined;
  const errors: string[] = [];
  let browser: Browser;
  try {
    browser = await chromium.launch({
      headless: true,
      chromiumSandbox: true,
      timeout: 10_000,
    });
  } catch {
    throw new ProjectError(
      "PREVIEW_UNAVAILABLE",
      "Playwright Chromium could not start. Install its operating-system dependencies, then restart the MCP server.",
    );
  }

  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
      serviceWorkers: "block",
    });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(MAX_RENDER_MS);
    await page.setContent(
      '<!doctype html><meta charset="utf-8"><style>html,body,#stage{margin:0;width:100%;height:100%;overflow:hidden}#stage{background:#fff}</style><main id="stage"></main>',
      { waitUntil: "domcontentloaded", timeout: MAX_RENDER_MS },
    );
    const status = await page.evaluate(
      ({ sourceDoc, values, timeoutMs }) =>
        new Promise<{ ready: boolean; error: string | null }>((resolve) => {
          const stage = document.querySelector<HTMLElement>("#stage");
          const iframe = document.createElement("iframe");
          let settled = false;
          const finish = (ready: boolean, error: string | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            stage?.setAttribute("data-ready", String(ready));
            resolve({ ready, error });
          };
          const timer = setTimeout(
            () =>
              finish(
                false,
                "Interactive slide did not finish within the 5 second preview limit.",
              ),
            timeoutMs,
          );
          iframe.setAttribute("sandbox", "allow-scripts");
          iframe.setAttribute("referrerpolicy", "no-referrer");
          iframe.style.cssText =
            "border:0;width:100%;height:100%;display:block";
          window.addEventListener("message", (event: MessageEvent<unknown>) => {
            if (
              event.source !== iframe.contentWindow ||
              event.origin !== "null"
            )
              return;
            if (typeof event.data !== "object" || event.data === null) return;
            const message = event.data as { type?: unknown; message?: unknown };
            if (message.type === "interactive-ready") {
              finish(true, null);
            } else if (message.type === "interactive-error") {
              finish(
                false,
                typeof message.message === "string"
                  ? message.message.slice(0, 4_000)
                  : "Interactive slide failed.",
              );
            }
          });
          iframe.addEventListener(
            "load",
            () => {
              iframe.contentWindow?.postMessage(
                { type: "interactive-init", parameters: values },
                "*",
              );
            },
            { once: true },
          );
          iframe.srcdoc = sourceDoc;
          stage?.append(iframe);
        }),
      {
        sourceDoc: interactiveSourceDocument(source, renderer, localThree),
        values: parameters,
        timeoutMs: MAX_RENDER_MS,
      },
    );
    if (!status.ready && status.error)
      errors.push(status.error.slice(0, 4_000));
    if (status.ready) {
      try {
        const png = await page.locator("#stage").screenshot({
          type: "png",
          timeout: MAX_RENDER_MS,
          animations: "disabled",
        });
        if (png.byteLength <= MAX_PREVIEW_BYTES) {
          return {
            frame: {
              data: png.toString("base64"),
              mimeType: "image/png",
              timestamp: null,
              width: WIDTH,
              height: HEIGHT,
            },
            errors,
            parameters,
            usedFallback: false,
          };
        }
        errors.push(
          "Interactive preview image exceeded the 8 MB output limit.",
        );
      } catch {
        errors.push("Interactive preview image could not be captured.");
      }
    }
    const fallbackBuffer = Buffer.from(fallback);
    if (fallbackBuffer.byteLength > MAX_PREVIEW_BYTES) {
      throw new ProjectError(
        "PREVIEW_LIMIT",
        "The interactive fallback exceeds the 8 MB preview limit.",
      );
    }
    return {
      frame: {
        data: fallbackBuffer.toString("base64"),
        mimeType: "image/png",
        timestamp: null,
        width: pngDimension(fallbackBuffer, 16),
        height: pngDimension(fallbackBuffer, 20),
      },
      errors,
      parameters,
      usedFallback: true,
    };
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError(
      "PREVIEW_FAILED",
      "The isolated interactive preview could not be rendered.",
      { cause: error },
    );
  } finally {
    await browser.close();
  }
}

async function localThreeSources(): Promise<string> {
  threeSources ??= (async () => {
    const modulePath = fileURLToPath(import.meta.resolve("three"));
    const result = await build({
      entryPoints: [modulePath],
      bundle: true,
      format: "iife",
      globalName: "THREE",
      minify: true,
      platform: "browser",
      target: "es2022",
      write: false,
    });
    const bundle = result.outputFiles[0]?.text;
    if (!bundle)
      throw new Error("esbuild did not produce the local Three.js bundle.");
    return bundle;
  })();
  try {
    return await threeSources;
  } catch (cause) {
    throw new ProjectError(
      "PREVIEW_UNAVAILABLE",
      "The locally bundled Three.js runtime could not be loaded.",
      { cause },
    );
  }
}

function pngDimension(png: Buffer, offset: number): number {
  if (png.byteLength < 24) {
    throw new ProjectError(
      "PREVIEW_FAILED",
      "The interactive fallback PNG is incomplete.",
    );
  }
  const dimension = png.readUInt32BE(offset);
  if (dimension < 1 || dimension > (offset === 16 ? 1_600 : 1_200)) {
    throw new ProjectError(
      "PREVIEW_LIMIT",
      "The interactive fallback dimensions exceed the preview limit.",
    );
  }
  return dimension;
}

function validatedParameters(
  declarations: Record<string, InteractiveParameter>,
  overrides: Record<string, number | boolean | string> | undefined,
): Record<string, number | boolean | string> {
  const parameters: Record<string, number | boolean | string> = Object.create(
    null,
  ) as Record<string, number | boolean | string>;
  for (const [name, declaration] of Object.entries(declarations)) {
    parameters[name] = declaration.default;
  }
  if (!overrides) return parameters;
  if (Object.keys(overrides).length > 64) {
    throw new ProjectError(
      "INVALID_REQUEST",
      "Interactive preview accepts at most 64 parameter values.",
    );
  }
  for (const [name, value] of Object.entries(overrides)) {
    const declaration = declarations[name];
    if (!declaration) {
      throw new ProjectError(
        "INVALID_REQUEST",
        `Unknown interactive parameter: ${name}.`,
      );
    }
    const valid =
      declaration.type === "number"
        ? typeof value === "number" &&
          Number.isFinite(value) &&
          value >= declaration.min &&
          value <= declaration.max
        : declaration.type === "boolean"
          ? typeof value === "boolean"
          : typeof value === "string" && declaration.options.includes(value);
    if (!valid) {
      throw new ProjectError(
        "INVALID_REQUEST",
        `Invalid value for interactive parameter: ${name}.`,
      );
    }
    parameters[name] = value;
  }
  return parameters;
}

function interactiveSourceDocument(
  source: string,
  renderer: InteractiveRenderer,
  three?: string,
): string {
  const sourceLiteral = JSON.stringify(source).replaceAll("<", "\\u003c");
  const moduleLiteral =
    renderer === "webgl" && three
      ? JSON.stringify(three).replaceAll("<", "\\u003c")
      : "''";
  const policy = [
    "default-src 'none'",
    renderer === "webgl"
      ? "script-src 'unsafe-inline' blob:"
      : "script-src 'unsafe-inline'",
    "worker-src blob:",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "connect-src 'none'",
    "font-src data:",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join("; ");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<style>html,body{width:100%;height:100%;margin:0;overflow:hidden}canvas{width:100%;height:100%;display:block}</style></head>
<body><canvas width="${WIDTH}" height="${HEIGHT}" aria-label="Interactive slide canvas"></canvas><script>
(() => {
  const source = ${sourceLiteral};
  const renderer = ${JSON.stringify(renderer)};
  const threeModuleSource = ${moduleLiteral};
  const canvas = document.querySelector('canvas');
  const send = (type, message) => parent.postMessage({ type, message }, '*');
  let worker = null;
  let workerUrl = '';
  let reported = false;
  const releaseModuleUrls = () => {
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    workerUrl = '';
  };
  const report = (message) => {
    if (reported) return;
    reported = true;
    worker?.terminate();
    releaseModuleUrls();
    send('interactive-error', String(message).slice(0, 4000));
  };
  window.onerror = (_message, _file, _line, _column, error) => {
    report(error?.stack || _message || 'Interactive frame failed.');
  };
  window.onunhandledrejection = (event) => {
    report(event.reason?.stack || event.reason?.message || event.reason);
  };
  window.addEventListener('message', (event) => {
    if (event.source !== parent || !event.data || typeof event.data !== 'object' ||
        event.data.type !== 'interactive-init' || worker ||
        !event.data.parameters || typeof event.data.parameters !== 'object') return;
    if (!canvas || typeof canvas.transferControlToOffscreen !== 'function') {
      report('This browser does not support isolated Canvas rendering.');
      return;
    }
    const workerSource = \`
\${renderer === "webgl" ? threeModuleSource : ""}
const rendererMode = \${JSON.stringify(renderer)};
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
    ctx = rendererMode === 'webgl' ? null : canvas.getContext('2d');
    parameters = Object.freeze(event.data.parameters);
    if (rendererMode !== 'webgl' && !ctx) { reportError('Canvas 2D context is unavailable.'); return; }
    try {
      const startSlide = () => { \${source} };
      startSlide();
      if (typeof self.onResize === 'function') self.onResize({ width: canvas.width, height: canvas.height });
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
    workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    worker = new Worker(workerUrl, { type: 'classic' });
    worker.onmessage = (message) => {
      if (message.data?.type === 'ready') {
        releaseModuleUrls();
        send('interactive-ready', '');
      } else if (message.data?.type === 'error') {
        report(message.data.message);
      }
    };
    worker.onerror = (error) => report(
      error.message || error.error?.stack || error.error?.message ||
      (error.filename ? \`Interactive worker failed to load: \${error.filename}\` : 'Interactive script failed.'),
    );
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage(
      { type: 'init', canvas: offscreen, parameters: event.data.parameters },
      [offscreen],
    );
  });
})();
</script></body></html>`;
}
