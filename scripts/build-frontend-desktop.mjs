import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const frontendRoot = path.join(repositoryRoot, "frontend");
const require = createRequire(path.join(frontendRoot, "package.json"));
const viteCli = path.resolve(
  path.dirname(require.resolve("vite")),
  "../../bin/vite.js",
);

function run(command, args, env = process.env) {
  const child = spawn(command, args, {
    cwd: frontendRoot,
    env,
    stdio: "inherit",
  });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else
        reject(new Error(`Desktop frontend build failed (${signal ?? code}).`));
    });
  });
}

await run(process.execPath, [
  path.join(repositoryRoot, "node_modules/typescript/bin/tsc"),
  "-b",
]);
await run(process.execPath, [viteCli, "build"], {
  ...process.env,
  VITE_API_MODE: "live",
  VITE_API_BASE_URL: "",
});
