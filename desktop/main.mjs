import { app, BrowserWindow, Menu } from "electron";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { cp, mkdir, stat } from "node:fs/promises";
import { createServer, request } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const smokeTest = process.argv.includes("--smoke-test");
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
  if (app.isPackaged) {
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
  return {
    command: process.execPath,
    args: [
      path.join(appRoot, "backend/.build/cli/main.js"),
      "serve",
      projectPath,
    ],
    env: process.env,
  };
}

function proxyApi(req, res) {
  const upstream = request(
    {
      host: "127.0.0.1",
      port: backendPort,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: `127.0.0.1:${backendPort}` },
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

async function waitForBackend(child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Paper OS backend exited with code ${child.exitCode}.`);
    }
    try {
      const response = await fetch(
        `http://127.0.0.1:${backendPort}/api/health`,
      );
      if (response.ok) return;
    } catch {
      // The service is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Paper OS backend did not become ready within 30 seconds.");
}

function createWindow(configuredUrl = frontendUrl) {
  const url = new URL(`${configuredUrl.replace(/\/$/, "")}/`);
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "Paper OS",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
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
  window.once("ready-to-show", () => window.show());

  if (smokeTest) {
    window.webContents.once("did-finish-load", async () => {
      try {
        const rendererReady = await window.webContents.executeJavaScript(
          `document.querySelector('#root')?.childElementCount > 0
            && typeof window.require === 'undefined'
            && typeof process === 'undefined'`,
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
        process.stdout.write(
          "Packaged renderer and demo-project smoke test passed.\n",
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
          `Paper OS renderer failed to load (${code}): ${description}\n`,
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
    Menu.setApplicationMenu(null);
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
    stdio: "inherit",
  });
  await waitForBackend(backend);
  staticServer = await startStaticServer();
  Menu.setApplicationMenu(null);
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
  void stop().then(() => app.quit());
});
app.on("window-all-closed", () => app.quit());
