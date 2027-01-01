import { app, BrowserWindow, dialog, ipcMain, Menu } from "electron";
import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { cp, mkdir, stat } from "node:fs/promises";
import { createServer, request } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const smokeTest = process.argv.includes("--smoke-test");
// CI runners have no usable GPU; waiting on it can stall canvas start-up.
if (smokeTest && process.env.KERNOVA_SMOKE_DISABLE_GPU === "1") {
  app.disableHardwareAcceleration();
}
const backendPort = 4318;
const frontendPort = 5174;
const frontendUrl = `http://127.0.0.1:${frontendPort}`;
const appRoot = app.isPackaged
  ? app.getAppPath()
  : path.resolve(__dirname, "..");
const externalDesktopUrl = process.env.PAPER_OS_DESKTOP_URL;
let backend;
let staticServer;
let quitting = false;
let mainWindow;
let trustedOrigin;
let rendererListening = false;
const pendingDocuments = [];
const documentFilters = [{ name: "Kernova Slides Document", extensions: ["pos"] }];

// Flags and remote URLs are ignored; the backend validates local documents.
function documentPath(argument, cwd) {
  if (argument.startsWith("-")) return null;
  let candidate = argument;
  try {
    if (/^file:/i.test(argument)) candidate = fileURLToPath(argument);
    else if (/^[a-z][a-z\d+.-]+:\/\//i.test(argument)) return null;
    if (!/\.pos$/i.test(candidate)) return null;
    return path.resolve(cwd, candidate);
  } catch {
    return null;
  }
}

function flushDocuments() {
  if (!rendererListening || !mainWindow || mainWindow.isDestroyed()) return;
  while (pendingDocuments.length > 0) {
    mainWindow.webContents.send("documents:open", pendingDocuments.shift());
  }
}

function queueDocument(argument, cwd = process.cwd()) {
  const document = documentPath(argument, cwd);
  if (!document) return;
  pendingDocuments.push(document);
  flushDocuments();
}

function focusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const frame = event.senderFrame;
  return (
    event.sender === mainWindow.webContents &&
    frame !== null &&
    frame === mainWindow.webContents.mainFrame &&
    new URL(frame.url).origin === trustedOrigin
  );
}

async function selectOpenPath() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Open Kernova Slides Document",
    filters: documentFilters,
    properties: ["openFile"],
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

async function selectSavePath() {
  let defaultPath = "Untitled.pos";
  while (true) {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Save Kernova Slides Document",
      defaultPath,
      filters: documentFilters,
      properties: ["showOverwriteConfirmation"],
    });
    if (result.canceled || !result.filePath) return null;
    if (/\.pos$/i.test(result.filePath)) return result.filePath;
    defaultPath = `${result.filePath}.pos`;
    // Ask again if adding the extension would overwrite an unconfirmed file.
    if (!existsSync(defaultPath)) return defaultPath;
  }
}

function registerDocumentIpc() {
  for (const [channel, select] of [
    ["documents:select-open", selectOpenPath],
    ["documents:select-save", selectSavePath],
  ]) {
    ipcMain.handle(channel, (event) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted sender.");
      return select();
    });
  }
  ipcMain.on("documents:ready", (event) => {
    if (!isTrustedSender(event)) return;
    rendererListening = true;
    flushDocuments();
  });
}

function sendSave(saveAs) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("documents:save", saveAs);
}

function setApplicationMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
      {
        label: "File",
        submenu: [
          {
            label: "Open .pos…",
            accelerator: "CmdOrCtrl+O",
            click: async () => {
              if (!mainWindow || mainWindow.isDestroyed()) return;
              const selected = await selectOpenPath();
              if (selected) queueDocument(selected);
            },
          },
          {
            label: "Save",
            accelerator: "CmdOrCtrl+S",
            click: () => sendSave(false),
          },
          {
            label: "Save As…",
            accelerator: "CmdOrCtrl+Shift+S",
            click: () => sendSave(true),
          },
          { type: "separator" },
          { role: process.platform === "darwin" ? "close" : "quit" },
        ],
      },
      { role: "editMenu" },
    ]),
  );
}

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

function backendCommand(projectPath) {
  return {
    command: process.execPath,
    args: [
      path.join(appRoot, "backend/.build/cli/main.js"),
      "serve",
      projectPath,
    ],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  };
}

function proxyApi(req, res) {
  const upstream = request(
    {
      host: "127.0.0.1",
      port: backendPort,
      method: req.method,
      path: req.url,
      // Keep the browser's Host so the backend can reject DNS rebinding.
      headers: req.headers,
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    if (!res.headersSent)
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end(`Backend unavailable: ${error.message}`);
  });
  req.pipe(upstream);
}

function startStaticServer() {
  const dist = path.join(appRoot, "frontend/dist");
  const server = createServer((req, res) => {
    if (!req.url) {
      res.writeHead(400).end();
      return;
    }
    if (req.url.startsWith("/api/") || req.url.startsWith("/artifacts/")) {
      proxyApi(req, res);
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, frontendUrl).pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const relative =
      pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const requested = path.resolve(dist, relative);
    if (requested !== dist && !requested.startsWith(`${dist}${path.sep}`)) {
      res.writeHead(403).end();
      return;
    }
    void stat(requested)
      .then(async (details) => {
        if (!details.isFile())
          throw Object.assign(new Error("Not found"), { code: "ENOENT" });
        res.writeHead(200, {
          "content-type":
            mimeTypes[path.extname(requested)] ?? "application/octet-stream",
          "content-length": details.size,
        });
        if (req.method === "HEAD") res.end();
        else createReadStream(requested).pipe(res);
      })
      .catch(() => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        createReadStream(path.join(dist, "index.html")).pipe(res);
      });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(frontendPort, "127.0.0.1", () => resolve(server));
  });
}

async function prepareProjects() {
  const userData = app.getPath("userData");
  const fixturesRoot = path.join(userData, "fixtures");
  await mkdir(fixturesRoot, { recursive: true });
  for (const fixture of ["demo-lecture", "maxwell-equations"]) {
    const projectPath = path.join(fixturesRoot, fixture);
    try {
      await stat(projectPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      await cp(path.join(appRoot, "fixtures", fixture), projectPath, {
        recursive: true,
      });
    }
  }
  return {
    cwd: userData,
    demoProjectPath: path.join(fixturesRoot, "demo-lecture"),
  };
}

function waitForBackend(child) {
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timer);
      child.removeListener("message", onMessage);
      child.removeListener("exit", onExit);
      child.removeListener("error", finish);
      if (error) reject(error);
      else resolve();
    };
    const onMessage = (message) => {
      if (message?.type === "paper-os-backend-ready") finish();
    };
    const onExit = (code, signal) =>
      finish(new Error(`Kernova Slides backend exited before startup (${signal ?? code}).`));
    const timer = setTimeout(
      () => finish(new Error("Kernova Slides backend did not become ready within 30 seconds.")),
      30_000,
    );
    child.on("message", onMessage);
    child.once("exit", onExit);
    child.once("error", finish);
  });
}

function createWindow(configuredUrl = frontendUrl) {
  const url = new URL(`${configuredUrl.replace(/\/$/, "")}/`);
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "Kernova Slides",
    icon: path.join(
      appRoot,
      app.isPackaged
        ? "frontend/dist/icons/pwa-512.png"
        : "frontend/public/icons/pwa-512.png",
    ),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow = window;
  trustedOrigin = url.origin;
  // A new page has to subscribe again before queued documents are delivered.
  window.webContents.on("did-navigate", () => {
    rendererListening = false;
  });
  window.webContents.on("render-process-gone", () => {
    rendererListening = false;
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, destination) => {
    if (new URL(destination).origin !== url.origin) event.preventDefault();
  });
  window.webContents.on("will-redirect", (event, destination) => {
    if (new URL(destination).origin !== url.origin) event.preventDefault();
  });
  window.webContents.on("will-attach-webview", (event) =>
    event.preventDefault(),
  );
  window.webContents.on("will-prevent-unload", (event) => {
    const result = dialog.showMessageBoxSync(window, {
      type: "warning",
      message: "This presentation has unsaved changes.",
      detail: "Return to Kernova Slides to save, or discard the changes.",
      buttons: ["Keep Editing", "Discard Changes"],
      defaultId: 0,
      cancelId: 0,
    });
    if (result === 1) event.preventDefault();
  });
  window.once("ready-to-show", () => window.show());

  if (smokeTest) {
    window.webContents.once("did-finish-load", async () => {
      try {
        const rendererReady = await window.webContents.executeJavaScript(
          `document.querySelector('#root')?.childElementCount > 0
            && typeof window.require === 'undefined'
            && typeof process === 'undefined'
            && ['open', 'save', 'onOpen', 'onSave']
              .every((key) => typeof window.paperOSDocuments?.[key] === 'function')`,
        );
        if (!rendererReady)
          throw new Error("The renderer did not mount securely.");
        const demoOpened = await window.webContents.executeJavaScript(
          `new Promise((resolve, reject) => {
            const button = [...document.querySelectorAll('button')]
              .find((item) => item.textContent?.includes('Open demo project'));
            if (!button) return reject(new Error('The demo project button was not rendered.'));
            button.click();
            const deadline = Date.now() + 15000;
            const check = () => {
              const error = document.querySelector('[role="alert"]');
              if (error) return reject(new Error(error.textContent || 'The demo project failed to open.'));
              if (document.querySelector('strong')?.textContent?.trim()) return resolve(true);
              if (Date.now() >= deadline) return reject(new Error('The demo project did not open in time.'));
              setTimeout(check, 100);
            };
            check();
          })`,
        );
        if (!demoOpened) throw new Error("The demo project did not open.");
        let interactiveId;
        let webglChecked = false;
        const networkRequests = [];
        const networkFilter = {
          urls: ["https://interactive.example.test/*"],
        };
        const networkListener = (details, callback) => {
          networkRequests.push(details.url);
          callback({ cancel: true });
        };
        const backendRequest = async (route, method = "GET", body) => {
          const response = await fetch(
            `http://127.0.0.1:${backendPort}${route}`,
            {
              method,
              headers: body
                ? { "content-type": "application/json" }
                : undefined,
              body: body ? JSON.stringify(body) : undefined,
            },
          );
          if (!response.ok)
            throw new Error(
              `Desktop smoke API ${route} failed (${response.status}).`,
            );
          return response.status === 204 ? null : response.json();
        };
        const waitForRenderer = async (
          expression,
          message,
          timeout = 10000,
        ) => {
          const deadline = Date.now() + timeout;
          while (Date.now() < deadline) {
            let timer;
            const result = await Promise.race([
              window.webContents.executeJavaScript(expression),
              new Promise((_, reject) => {
                timer = setTimeout(
                  () =>
                    reject(
                      new Error("The Electron renderer stopped responding."),
                    ),
                  1500,
                );
              }),
            ]).finally(() => clearTimeout(timer));
            if (result) return result;
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          throw new Error(message);
        };
        const clickRendererButton = async (label) => {
          const quoted = JSON.stringify(label);
          const clicked = await window.webContents.executeJavaScript(
            `(() => {
              const button = [...document.querySelectorAll('button')]
                .find((item) => item.textContent?.trim() === ${quoted});
              if (!button) return false;
              button.click();
              return true;
            })()`,
          );
          if (!clicked)
            throw new Error(`The desktop renderer did not show "${label}".`);
        };
        const startPresentation = async () => {
          await waitForRenderer(
            `location.pathname === '/workspace'
              && [...document.querySelectorAll('button')]
                .some((item) => item.textContent?.includes('Electron isolation smoke'))`,
            "The workspace was not ready for interactive smoke testing.",
          );
          await clickRendererButton("Present");
          await waitForRenderer(
            `[...document.querySelectorAll('button')]
              .some((item) => item.textContent?.trim() === 'Start presentation'
                && !item.disabled)`,
            "Presentation preflight did not become ready.",
          );
          await clickRendererButton("Start presentation");
          await waitForRenderer(
            `location.pathname === '/present'`,
            "The presentation did not start.",
          );
          // The route changes before React attaches its key handler, so an early
          // key press is lost. Repeat End until the last slide is shown.
          await waitForRenderer(
            `(() => {
              const position = document.body.textContent
                ?.match(/Slide (\\d+) \\/ (\\d+)/);
              if (position && position[1] === position[2]) return true;
              window.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'End', bubbles: true
              }));
              return false;
            })()`,
            "The presentation did not reach the interactive smoke slide.",
          );
        };
        try {
          window.webContents.session.webRequest.onBeforeRequest(
            networkFilter,
            networkListener,
          );
          const created = await backendRequest("/api/slides", "POST", {
            type: "interactive",
            title: "Electron isolation smoke",
          });
          interactiveId = created.id;
          const sourcePath = `slides/${interactiveId}/slide.js`;
          const metadataPath = `slides/${interactiveId}/slide.json`;
          const readFile = (path) =>
            backendRequest(`/api/files?path=${encodeURIComponent(path)}`);
          const replaceFile = async (path, content) => {
            const { expectedHash } = await readFile(path);
            await backendRequest("/api/files", "PUT", {
              path,
              content,
              expectedHash,
            });
          };
          const exitPresentation = async (message) => {
            await window.webContents.executeJavaScript(
              `window.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Escape', bubbles: true
              }))`,
            );
            await waitForRenderer(`location.pathname === '/workspace'`, message);
          };
          await replaceFile(
            sourcePath,
            `if ('window' in self || 'document' in self || 'parent' in self || 'top' in self) {
  throw new Error('Main application access is available');
}
ctx.fillRect(0, 0, canvas.width, canvas.height);
fetch('https://interactive.example.test/probe').then(() => {
  throw new Error('NETWORK_ALLOWED');
}).catch((error) => {
  if (error.message === 'NETWORK_ALLOWED') throw error;
});`,
          );
          await startPresentation();
          const frameExpression = `(() => {
            const frame = document.querySelector(
              'iframe[title="Electron isolation smoke interactive canvas"]'
            );
            if (!frame) return null;
            return {
              sandbox: frame.getAttribute('sandbox'),
              opaque: frame.contentDocument === null,
              ready: frame.getAttribute('data-ready') === 'true'
            };
          })()`;
          const frame = await waitForRenderer(
            `(() => {
              const state = ${frameExpression};
              const error = document.querySelector('.presenter-interactive-error');
              if (error) return { error: error.textContent };
              return state?.ready ? state : null;
            })()`,
            "The isolated Electron canvas did not initialize.",
            30000,
          );
          if (frame.error)
            throw new Error(`The Electron canvas slide failed: ${frame.error}`);
          if (frame.sandbox !== "allow-scripts" || !frame.opaque) {
            throw new Error("The Electron interactive frame was not isolated.");
          }
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (networkRequests.length)
            throw new Error(
              "Interactive content made a network request in Electron.",
            );

          await exitPresentation("The Electron presentation did not exit.");

          const canvasMetadata = (await readFile(metadataPath)).content;
          await replaceFile(
            metadataPath,
            JSON.stringify({
              ...JSON.parse(canvasMetadata),
              renderer: "webgl",
            }),
          );
          // A thrown error keeps the frame from reporting ready.
          await replaceFile(
            sourcePath,
            `const view = new THREE.WebGLRenderer({ canvas });
view.setClearColor(0xff0000);
view.render(new THREE.Scene(), new THREE.PerspectiveCamera());
const gl = view.getContext();
const pixel = new Uint8Array(4);
gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
if (pixel[0] !== 255) throw new Error('WEBGL_PIXEL_MISSING');`,
          );
          await startPresentation();
          const webgl = await waitForRenderer(
            `(() => {
              const state = ${frameExpression};
              const error = document.querySelector('.presenter-interactive-error');
              if (error) return { error: error.textContent };
              return state?.ready ? state : null;
            })()`,
            "The Electron WebGL slide did not initialize.",
            30000,
          );
          // GPU-less machines, such as Linux CI runners, block WebGL contexts.
          // Report that instead of failing or claiming WebGL was checked.
          webglChecked = !/Error creating WebGL context/.test(webgl.error ?? "");
          if (!webglChecked) {
            process.stdout.write(
              "WebGL is unavailable on this machine; skipped the WebGL check.\n",
            );
          } else if (webgl.error) {
            throw new Error(`The Electron WebGL slide failed: ${webgl.error}`);
          } else if (webgl.sandbox !== "allow-scripts" || !webgl.opaque) {
            throw new Error("The Electron WebGL frame was not isolated.");
          }
          await exitPresentation("The WebGL presentation did not exit.");

          await replaceFile(metadataPath, canvasMetadata);
          await replaceFile(sourcePath, "while (true) {}");
          await startPresentation();
          await waitForRenderer(
            `Boolean(document.querySelector(
              'iframe[title="Electron isolation smoke interactive canvas"]'
            ))`,
            "The frozen Electron slide did not load.",
          );
          const responsive = await waitForRenderer(
            `document.querySelector('iframe[title="Electron isolation smoke interactive canvas"]')
              ?.getAttribute('sandbox') === 'allow-scripts'`,
            "The Electron renderer stopped responding to the frozen slide.",
            2000,
          );
          if (!responsive)
            throw new Error("The Electron renderer did not remain responsive.");
          await waitForRenderer(
            `[...document.querySelectorAll('button')]
              .some((item) => item.textContent?.trim() === 'Reset interactive slide')`,
            "The frozen Electron slide did not offer reset.",
            7000,
          );
          await clickRendererButton("Reset interactive slide");
          await window.webContents.executeJavaScript(
            `window.dispatchEvent(new KeyboardEvent('keydown', {
              key: 'Escape', bubbles: true
            }))`,
          );
          await waitForRenderer(
            `location.pathname === '/workspace'`,
            "The Electron renderer did not recover from the frozen slide.",
          );
        } finally {
          window.webContents.session.webRequest.onBeforeRequest(
            networkFilter,
            null,
          );
          if (interactiveId) {
            await backendRequest(
              `/api/slides/${encodeURIComponent(interactiveId)}`,
              "DELETE",
            );
          }
        }
        process.stdout.write(
          `Packaged renderer, interactive isolation, network blocking, ${webglChecked ? "WebGL, " : ""}and freeze recovery smoke test passed.\n`,
        );
        app.quit();
      } catch (error) {
        process.stderr.write(
          `${error instanceof Error ? error.message : "Packaged desktop smoke test failed."}\n`,
        );
        exitWithCleanup(1);
      }
    });
    window.webContents.on(
      "did-fail-load",
      (_event, code, description, _url, isMainFrame) => {
        if (!isMainFrame) return;
        process.stderr.write(
          `Kernova Slides renderer failed to load (${code}): ${description}\n`,
        );
        exitWithCleanup(1);
      },
    );
  }

  void window.loadURL(url.href).catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : "The desktop renderer failed to load."}\n`,
    );
    exitWithCleanup(1);
  });
}

async function start() {
  if (externalDesktopUrl) {
    const externalUrl = new URL(externalDesktopUrl);
    if (
      externalUrl.origin !== "http://127.0.0.1:5174" ||
      externalUrl.pathname !== "/"
    ) {
      throw new Error(
        "The desktop renderer must use its trusted local development server.",
      );
    }
    setApplicationMenu();
    createWindow(externalDesktopUrl);
    return;
  }
  const { cwd, demoProjectPath } = await prepareProjects();
  const launch = backendCommand(demoProjectPath);
  backend = spawn(launch.command, launch.args, {
    cwd,
    env: {
      ...launch.env,
      SLIDEFORGE_BUILDER: "mock",
      SLIDEFORGE_HOST: "127.0.0.1",
      SLIDEFORGE_PORT: String(backendPort),
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  await waitForBackend(backend);
  staticServer = await startStaticServer();
  setApplicationMenu();
  createWindow();
}

async function stop() {
  if (quitting) return;
  quitting = true;
  if (staticServer?.listening) {
    staticServer.closeAllConnections();
    await new Promise((resolve) => staticServer.close(resolve));
  }
  if (backend && backend.exitCode === null && backend.signalCode === null) {
    const exited = new Promise((resolve) => backend.once("exit", resolve));
    backend.kill("SIGTERM");
    await Promise.race([
      exited,
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
    if (backend.exitCode === null && backend.signalCode === null) {
      backend.kill("SIGKILL");
    }
  }
}

function exitWithCleanup(code) {
  void stop()
    .catch((error) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : "Desktop cleanup failed."}\n`,
      );
    })
    .then(() => app.exit(code));
}

function run() {
  app.on("open-file", (event, filePath) => {
    event.preventDefault();
    queueDocument(filePath);
    focusWindow();
  });
  // The original argv is forwarded because Chromium may rewrite the one it passes.
  app.on("second-instance", (_event, _argv, workingDirectory, data) => {
    for (const argument of data?.argv ?? [])
      queueDocument(argument, workingDirectory);
    focusWindow();
  });
  for (const argument of process.argv.slice(1)) queueDocument(argument);
  registerDocumentIpc();

  app
    .whenReady()
    .then(start)
    .catch((error) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : "Desktop startup failed."}\n`,
      );
      exitWithCleanup(1);
    });

  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
      return;
    }
    exitWithCleanup(0);
  });
  app.on("window-all-closed", () => app.quit());
}

if (app.requestSingleInstanceLock({ argv: process.argv.slice(1) })) {
  run();
} else {
  if (smokeTest)
    process.stderr.write("Close Kernova Slides before running the smoke test.\n");
  app.exit(smokeTest ? 1 : 0);
}
