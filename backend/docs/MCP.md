# SlideForge MCP server

## Start

```sh
# From the repository root, copy the demo before letting the server edit it.
cp -R fixtures/demo-lecture .slideforge-demo-lecture
npm install
npm run build --workspace @slideforge/backend
node backend/.build/cli/main.js mcp /absolute/path/to/.slideforge-demo-lecture
```

PowerShell:

```powershell
Copy-Item -Recurse fixtures/demo-lecture .slideforge-demo-lecture
npm install
npm run build --workspace @slideforge/backend
node backend/.build/cli/main.js mcp "$PWD/.slideforge-demo-lecture"
```

The stdio transport reserves stdout for MCP protocol messages; logs go to stderr.
The project root is fixed at startup, and file tools cannot escape or access
`.git`, `node_modules`, `.slideforge`, `build/`, absolute paths, symlinks,
Windows drives or UNC paths.

## Optional Bash terminal

The `terminal_run` tool is disabled by default. To expose it, set
`SLIDEFORGE_ENABLE_TERMINAL=1` in the MCP server environment. On Windows, make
Git Bash available as `bash.exe` on `PATH`, or set `SLIDEFORGE_BASH_PATH` to its
full path (for example, `C:\Program Files\Git\bin\bash.exe`).

Each call starts a fresh, non-interactive Bash process in the project root or a
validated project-relative subdirectory. Commands have a 60-second maximum and
32 KB output limit per stream. It is not a persistent terminal session.

**Security:** Bash commands run with the same operating-system permissions as
the MCP server and can read or modify anything that account can access. The
working-directory restriction is not a filesystem sandbox; a command can
change directories or access paths outside the project. Enable this only for
trusted MCP clients and models. The tool is opt-in to avoid granting shell
access merely by connecting to the project MCP server.

Mock builds produce placeholder output; they do not compile or validate LaTeX
or Manim sources. Use a copy of `fixtures/demo-lecture` so MCP edits cannot
change the checked-in demo.

## Client configuration

```json
{
  "mcpServers": {
    "slideforge": {
      "command": "node",
      "args": ["/absolute/path/to/backend/.build/cli/main.js", "mcp", "/absolute/path/to/.slideforge-demo-lecture"],
      "env": {
        "SLIDEFORGE_BUILDER": "mock"
      }
    }
  }
}
```

Windows:

```json
{
  "mcpServers": {
    "slideforge": {
      "command": "node.exe",
      "args": ["C:\\slideforge\\backend\\.build\\cli\\main.js", "mcp", "C:\\slideforge\\.slideforge-demo-lecture"],
      "env": {
        "SLIDEFORGE_BUILDER": "mock"
      }
    }
  }
}
```

## Tool reference

| Tool | Purpose |
|---|---|
| `project_health` | Project name, slide count, builder mode, toolchain availability and server version. |
| `list_slides` | List ordered slide summaries. |
| `get_slide` | Read one slide summary and metadata. |
| `list_files` | Bounded project tree with relative paths, sizes and types. |
| `read_file` | Read UTF-8 text up to 1 MB. |
| `write_file` | Atomic conflict-aware text write with optional expected SHA-256 hash. |
| `create_slide` | Create a text or video slide. |
| `update_slide` | Patch title, notes, depth, caption or scene class. |
| `duplicate_slide` | Duplicate a slide. |
| `reorder_slides` | Replace the complete slide order. |
| `delete_slide` | Delete a slide after `confirm: true`. |
| `mark_video_verified` | Mark a video verified only after a low render exists. |
| `build_slide` | Start or optionally wait for one slide build. |
| `build_all` | Start or optionally wait for all slide builds. |
| `render_video` | Start low/high video rendering; high requires verification. |
| `render_preview` | Return a built real slide as MCP image content; video returns up to three representative frames. |
| `get_diagnostics` | Get structured source diagnostics with severity, file, line/column and a short excerpt where available. |
| `get_job` | Get status, progress and last 50 log lines. |
| `list_jobs` | List all jobs. |
| `cancel_job` | Cancel a queued or running job. |
| `terminal_run` (optional) | Run one bounded Bash command when explicitly enabled. |

Every tool returns structured content and a short text summary. Failures return
`isError: true`, a stable code and a readable message.

`render_preview` reads only current, successful real build output. It rejects
mock output, stale/missing/failed output and oversized artifacts; PDFs are
limited to 32 MB, videos to 64 MB, frames to three, and each FFmpeg operation
to 15 seconds; PDF loading, page loading and rasterization are each limited to
10 seconds. The response includes MCP image content plus the output version,
dimensions and video frame timestamps. Mock mode does not validate LaTeX or
Manim; `get_diagnostics` reports that limitation and `get_job` retains bounded
raw build-log access.

## VS Code

Copy the demo lecture as described above, then save this as
`.vscode/mcp.json` (adjust the server path if the repository is elsewhere):

```json
{
  "servers": {
    "slideforge": {
      "type": "stdio",
      "command": "node",
      "args": [
        "${workspaceFolder}/backend/.build/cli/main.js",
        "mcp",
        "${workspaceFolder}/.slideforge-demo-lecture"
      ],
      "env": {
        "SLIDEFORGE_BUILDER": "mock",
        "SLIDEFORGE_ENABLE_TERMINAL": "1",
        "SLIDEFORGE_BASH_PATH": "C:\\Program Files\\Git\\bin\\bash.exe"
      }
    }
  }
}
```

## Worked workflow

1. Call `create_slide` with `type: "text"` and a title.
2. Call `list_slides` to obtain the generated slide id.
3. Call `read_file` with `path: "slides/<id>/slide.tex"` and save its `hash`.
4. Call `write_file` with `path: "slides/<id>/slide.tex"`, Beamer body
   `content`, and `expectedHash` set to the hash from `read_file`.
5. Call `build_slide` with `slideId`, `force: true`, and `waitSeconds: 60`.
6. If the build failed, call `get_diagnostics` with `slideId`.
7. Re-read the source to get its current hash before another edit, then call
   `write_file` with that hash as `expectedHash` and build again.
