# SlideForge MCP server

## Start

```sh
cd backend
npm install
npm run build
node .build/cli/main.js mcp /absolute/path/to/demo-lecture
```

The stdio transport reserves stdout for MCP protocol messages; logs go to stderr.
The project root is fixed at startup, and file tools cannot escape or access
`.git`, `node_modules`, `.slideforge`, `build/`, absolute paths, symlinks,
Windows drives or UNC paths.

## Client configuration

```json
{
  "mcpServers": {
    "slideforge": {
      "command": "node",
      "args": ["/absolute/path/to/backend/.build/cli/main.js", "mcp", "/absolute/path/to/fixtures/demo-lecture"],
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
      "args": ["C:\\slideforge\\backend\\.build\\cli\\main.js", "mcp", "C:\\slideforge\\fixtures\\demo-lecture"],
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
| `get_diagnostics` | Get project or slide diagnostics. |
| `get_job` | Get status, progress and last 50 log lines. |
| `list_jobs` | List all jobs. |
| `cancel_job` | Cancel a queued or running job. |

Every tool returns structured content and a short text summary. Failures return
`isError: true`, a stable code and a readable message.

## Worked workflow

1. Call `create_slide` with `type: "text"` and a title.
2. Call `list_slides` to obtain the generated slide id.
3. Call `write_file` with `path: "slides/<id>/slide.tex"` and Beamer body content.
4. Call `build_slide` with `slideId`, `force: true`, and `waitSeconds: 60`.
5. If the build failed, call `get_diagnostics` with `slideId`.
6. Fix the exact source location with `write_file`, then call `build_slide` again.
