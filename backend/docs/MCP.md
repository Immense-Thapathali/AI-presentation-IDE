# Kernova Slides MCP server

The MCP server identifies itself as `kernova-slides` and displays the product
title **Kernova Slides**. Existing clients may retain their own local server
configuration key; the CLI still provides a `slideforge` compatibility alias.

## Start

```sh
# From the repository root, copy the demo before letting the server edit it.
cp -R fixtures/demo-lecture .slideforge-demo-lecture
npm install
npm run build --workspace @kernova-slides/backend
node backend/.build/cli/main.js mcp /absolute/path/to/.slideforge-demo-lecture
```

PowerShell:

```powershell
Copy-Item -Recurse fixtures/demo-lecture .slideforge-demo-lecture
npm install
npm run build --workspace @kernova-slides/backend
node backend/.build/cli/main.js mcp "$PWD/.slideforge-demo-lecture"
```

The stdio transport reserves stdout for MCP protocol messages; logs go to stderr.
The project root is fixed at startup, and file tools cannot escape or access
`.git`, `node_modules`, `.slideforge`, `build/`, absolute paths, symlinks,
Windows drives or UNC paths.
Authoring changes made through MCP save a bounded checkpoint under the
project-internal `.slideforge/checkpoints` directory before editing or deleting.
File tools cannot read, write or search that internal directory.
Reserved path segments are checked case-insensitively, and same-path
`write_file`, `edit_file` and `add_asset` calls are serialized so hash/existence
checks remain valid through the write.
`write_file` and `edit_file` apply the same metadata checks as REST file saves:
the manifest may only list loadable slides, a case variant of `slideforge.json`
or `slide.json` is rejected, and metadata may not name a missing source file.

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
    "kernova-slides": {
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
    "kernova-slides": {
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
| `project_health` | Project name, slide count, builder mode, LaTeX compiler, toolchain availability and server version. |
| `toolchain_doctor` | Per-tool state, version and error for pdfLaTeX, XeLaTeX, LuaLaTeX, Python, Manim, FFmpeg and Typst, plus `ready` for the current deck and suggested `fixes`. No paths are returned. |
| `list_slides` | List ordered slide summaries. |
| `get_slide` | Read one slide summary and metadata. |
| `list_files` | Bounded project tree with relative paths, sizes and types. |
| `read_file` | Read UTF-8 text up to 1 MB. |
| `write_file` | Atomic conflict-aware text write with optional expected SHA-256 hash. |
| `edit_file` | Replace one unique exact-text occurrence with a required current SHA-256 hash. |
| `add_asset` | Import a new PNG, JPEG, WebP or self-contained SVG asset (8 MB maximum), or an MP4/WebM video (64 MB maximum). |
| `search_files` | Literal text search with file, byte and result limits. |
| `list_checkpoints` | List recent checkpoint metadata without exposing saved file contents. |
| `restore_checkpoint` | Restore a checkpoint only with explicit `confirm: true`; first saves the current state. |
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
`edit_file` requires the SHA-256 returned by `read_file` and refuses missing or
ambiguous fragments. `add_asset` validates MIME type against the extension and
content signature; SVG imports reject active content and external references.
`search_files` scans no more than 2,000 files or 2 MB (with a 256 KB per-file
limit). Checkpoints are limited to 16 MB per file and 32 MB total, retain the
latest 100, and restore only project-relative validated paths. So that undo works
for large videos, the safety checkpoint taken by a restore also keeps files up to
64 MB (256 MB per restore) beside its record. `list_checkpoints` leaves out
damaged records.

## VS Code

Copy the demo lecture as described above, then save this as
`.vscode/mcp.json` (adjust the server path if the repository is elsewhere):

```json
{
  "servers": {
    "kernova-slides": {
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
4. Call `edit_file` with the exact `oldText`, replacement `newText`, and
   `expectedHash` set to the hash from `read_file`; or use `write_file` to
   replace the full file.
5. Call `build_slide` with `slideId`, `force: true`, and `waitSeconds: 60`.
6. If the build failed, call `get_diagnostics` with `slideId`.
7. Re-read the source to get its current hash before another edit. Use
   `list_checkpoints` and `restore_checkpoint` with `confirm: true` to recover a
   prior edit or deleted slide.

## Working with `.pos` documents

MCP uses the same unpacked working tree as the editor and builders. Run
`kernova-slides pos unpack lecture.pos lecture-work`, start MCP on `lecture-work`,
then use `kernova-slides pos pack lecture-work lecture-revised.pos` to save a
new container. `kernova-slides pos inspect lecture.pos` validates the package
and prints its manifest without running project code. See the
[format specification](../../docs/POS_FORMAT_SPEC.md).
