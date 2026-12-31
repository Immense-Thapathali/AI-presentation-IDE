# Kernova Slides — Product UI Direction

**Status:** Product direction confirmed; visual refinement remains iterative.
**Date:** 2026-12-25
**Companion to:** `plan.md` (architecture & delivery). Where this file mentions slices (S1–S6) or milestones (D1–D6), they refer to that plan.

**Brief for this version:** A familiar presentation-editor layout for a local-first text/LaTeX slide-output workspace. The built output is the main artifact; it is not an object-editing canvas.

## Product boundary

Kernova Slides presents slides authored as text or LaTeX. Normal mode uses a
presentation-style layout with slide navigation, grouped project/build actions,
a large output stage, and a collapsible build panel. The stage shows the
generated output cleanly without browser PDF-reader controls. It is read-only:
do not add PowerPoint-style object manipulation or a visual layout designer.
Source stays available as a separate, explicit editing action. Keep the chosen
dark, light, or system theme; the presentation-style layout must work in both.

---

## 0. Verdict: yes, there is a better direction

Your brief is strong on intent. Checking it against its own rules turned up four problems, and fixing them gives the product a sharper identity.

| #   | Problem in the brief                                                                                                                                                                        | Evidence                           | Change in v2                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | **The accent and the "verified" color are the same hue.** Brief: primary accent `#526B5D` (green) _and_ "green = verified". Every focused tab or button would look like a scientific claim. | Design conflict, not a taste issue | Accent becomes a cool **ink blue**. **Green is reserved for one meaning: Verified.** |
| 2   | **"Green = successful execution"** teaches users that exit code 0 means trustworthy. The brief itself warns against this.                                                                   | Brief §5                           | Run outcomes use neutral/ink. Only a matching rerun earns green.                     |
| 3   | **Secondary text `#777A73` fails WCAG AA** on the app background: **3.96:1** (needs 4.5:1 for small text). It is also 4.36:1 on white.                                                      | Computed (WCAG 2.x formula)        | `#5A5E58` → **6.05:1** on app bg, 6.61:1 on white                                    |
| 4   | **Color as the main state carrier** will fail color-blind users and the brief's own "never rely on color alone" rule.                                                                       | Brief §5                           | Every state gets a unique **glyph silhouette + label + color** (§3)                  |

Additional improvements: a persistent status bar; a clean **output stage** that never color-inverts figures; **"mark the exceptions"** visibility display; a single evidence-chain view for provenance; and a confirmation policy that replaces most modals with undo.

What I kept: warm-neutral paper light theme, graphite dark theme, a slide-navigation rail, large output stage, collapsible build panel, thin borders, minimal motion, typography-led hierarchy, and no dashboards/glass/gradients.

---

## 1. Design thesis

> **Kernova Slides is a slide-output workspace, not a dashboard.** It makes source-authored slides easy to build, inspect, and present.

### 1.1 What we take from each reference

| Reference                 | Take                                                                                                                                                      | Leave                                                                             |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Linear**                | Pixel-level consistency, tight 4px rhythm, crisp 1.5px icons, fast 100–150 ms transitions, command palette as a primary surface, calm hover/active states | Marketing-style gradients, heavy purple branding, issue-tracker density patterns  |
| **VS Code**               | Familiar layout, shortcuts, split panes, tabs, quick open, problems/terminal panel, remembered layouts                                                    | Extension-marketplace clutter, notification noise, dark-first assumptions         |
| **Apple**                 | Restraint, generous whitespace around the work, system-native window behavior, legibility, understated materials, obvious focus/selection                 | Skeuomorphism, translucency effects, oversized chrome                             |
| **Presentation software** | Slide navigation beside a large output stage, predictable build/present actions, keyboard-accessible panels                                               | WYSIWYG object editing, template marketplaces, and dense document-reader controls |

### 1.2 Principles (used to settle design arguments)

1. **The work is the brightest thing on screen.** Manuscript, code, and PDF get the lightest surfaces and the most space; chrome recedes.
2. **State is evidence, not mood.** Every status says what is known and what is not.
3. **Color is rationed.** One accent. Three semantic hues. Green means Verified, nothing else.
4. **Quiet by default, precise on demand.** Progressive disclosure: summary line first, hashes and argv on expand.
5. **Reversible over interruptive.** Prefer undo to confirmation dialogs, except where an action leaves the project (sharing, running untrusted code).
6. **Native feel.** Respect each OS's window controls, scrolling, text rendering, and shortcuts where practical.

---

## 2. Color system

> **Update:** the neutrals are now cool rather than warm, and the workspace uses
> a ribbon. `src/styles/tokens.css` is the source of truth for color values; the
> hex values and ratios in the tables below and in the appendix predate that
> change. The rules of meaning in 2.1 still apply.

All contrast figures below were **computed in this session** with the WCAG 2.x relative-luminance formula. They validate the numbers, not the _feel_; the palette still needs on-device review (see §11).

### 2.1 Rules of meaning

| Color                 | Meaning (only)                                                                      | Never used for                                                     |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Ink blue** (accent) | Focus, selection, primary action, links, "environment available", active navigation | Success claims                                                     |
| **Green**             | **Verified** reproduction (and nothing else)                                        | Run exit 0, git "added", generic success toasts, decoration        |
| **Amber**             | Needs review: stale, incomplete, uncertain, large-file or sensitive-file warning    | Decoration, "modified"                                             |
| **Red**               | Failure or a real security concern (secret found, conflict, failed run)             | Destructive-button styling by default (use neutral + confirm text) |
| **Neutral grays**     | Everything else, including successful but unverified runs and recorded state        | —                                                                  |

### 2.2 Light theme — "Paper"

| Token                        | Value                        | Notes                                                                          |
| ---------------------------- | ---------------------------- | ------------------------------------------------------------------------------ |
| `--bg-app`                   | `#F5F5F1`                    | Slightly less yellow than the brief's `#F5F4F0`; reads as paper, not parchment |
| `--bg-panel`                 | `#FAFAF8`                    | Sidebar, bottom panel                                                          |
| `--bg-editor`                | `#FFFFFF`                    | Writing/coding surface                                                         |
| `--bg-sunken`                | `#ECECE7`                    | PDF "bench", wells, code blocks in docs                                        |
| `--bg-hover` / `--bg-active` | `rgba(31,34,32,.05)` / `.08` | Row hover / pressed                                                            |
| `--border-hairline`          | `#DEDED8`                    | Dividers (decorative, 1.35:1 — never the only boundary of an input)            |
| `--border-strong`            | `#8A8C84`                    | Input and control boundaries: **3.41:1** on white, 3.12:1 on app bg            |
| `--text-1`                   | `#1F2220`                    | 16.1:1 on white                                                                |
| `--text-2`                   | `#5A5E58`                    | 6.61:1 white · 6.05:1 app · 5.58:1 sunken                                      |
| `--text-3`                   | `#6B6F68`                    | Placeholder, disabled-adjacent; ≥4.5:1 on white and panel                      |
| `--accent`                   | `#3D52C9`                    | 6.46:1 on white; text, links, focus                                            |
| `--accent-solid` / `-hover`  | `#3D52C9` / `#3143AD`        | White text: 6.46:1 / 8.28:1                                                    |
| `--accent-tint`              | `#E8EBFA`                    | Accent text on it: 5.45:1                                                      |
| `--selection`                | `#D4D9F5`                    | Text on it: 11.5:1                                                             |
| `--verified` / tint          | `#2B7A4B` / `#E4F2EA`        | 5.27:1 on white; 4.56:1 on tint                                                |
| `--warn` / tint              | `#8F5E00` / `#FBF1DC`        | 5.57:1 on white; 4.97:1 on tint                                                |
| `--error` / tint             | `#B42F2F` / `#FBE6E4`        | 6.20:1 on white; 5.18:1 on tint                                                |

### 2.3 Dark theme — "Graphite"

| Token                       | Value                 | Notes                                                        |
| --------------------------- | --------------------- | ------------------------------------------------------------ |
| `--bg-app`                  | `#141614`             | Never pure black                                             |
| `--bg-panel`                | `#181A17`             |                                                              |
| `--bg-editor`               | `#1B1D1A`             |                                                              |
| `--bg-elevated`             | `#232622`             | Menus, popovers, dialogs                                     |
| `--bg-sunken`               | `#101210`             | PDF bench                                                    |
| `--border-hairline`         | `#2E312C`             |                                                              |
| `--border-strong`           | `#6B7065`             | 3.34:1 on editor, 3.01:1 on elevated                         |
| `--text-1`                  | `#E4E6E0`             | 13.5:1 on editor                                             |
| `--text-2`                  | `#A2A79C`             | 6.91:1 editor · 6.23:1 elevated                              |
| `--text-3`                  | `#8A8F84`             | 5.13:1 editor · 4.62:1 elevated                              |
| `--accent`                  | `#8C9BFF`             | 6.67:1 editor (text/links/focus)                             |
| `--accent-solid` / `-hover` | `#4F5FD9` / `#4553C4` | White text 5.29:1 / higher; hover _darkens_ to keep contrast |
| `--accent-tint`             | `#23283F`             | Accent text: 5.70:1                                          |
| `--selection`               | `#2F3659`             | Text on it: 9.31:1                                           |
| `--verified` / tint         | `#5DB583` / `#1F2E25` | 6.79:1 editor · 5.69:1 on tint                               |
| `--warn` / tint             | `#D9A441` / `#33291A` | 7.55:1 · 6.34:1                                              |
| `--error` / tint            | `#EF7A72` / `#352120` | 6.22:1 · 5.54:1                                              |

Dark mode uses the same hues at lower saturation. Elevation comes from lighter surfaces plus a hairline, not shadows.

### 2.4 Syntax colors (code editor)

Restrained: five hues, no neon. All ≥5:1 on the editor surface in both themes.

| Role                   | Light            | Dark             |
| ---------------------- | ---------------- | ---------------- |
| Keyword                | `#5B4BB7` (6.70) | `#A99BFF` (7.13) |
| String                 | `#1F6F66` (5.96) | `#7CC7B8` (8.66) |
| Number / constant      | `#9A4D1F` (6.08) | `#E0A37A` (7.83) |
| Function / command     | `#2F4FB0` (7.33) | `#8FA8FF` (7.45) |
| Type / environment     | `#7A3E9D` (6.99) | `#C79BE0` (7.43) |
| Comment                | `#6B6F68` (5.12) | `#8A8F84` (5.13) |
| Operator / punctuation | `--text-2`       | `--text-2`       |

Syntax green is **not** used (teal for strings) so green stays exclusive to Verified.

---

## 3. State language (the signature element)

Kernova Slides' identity is that it **never overstates what it knows**. That is expressed through one consistent family of status glyphs. Each state has a **unique silhouette**, a **color**, and a **text label**; any one of the three is enough to tell them apart.

### 3.1 Provenance states (properties of a result)

| State                     | Glyph (16 px, 1.5 px stroke) | Color              | Label                 | Plain-language meaning (shown on hover/expand)                                                 |
| ------------------------- | ---------------------------- | ------------------ | --------------------- | ---------------------------------------------------------------------------------------------- |
| **Recorded**              | Empty circle                 | neutral `--text-2` | Recorded              | A run record links this result to its code, inputs, and environment. It has not been rerun.    |
| **Environment available** | Half-filled circle           | `--accent`         | Environment available | The recorded interpreter and lockfile can be resolved on this machine. No rerun was attempted. |
| **Verified**              | Filled circle with check     | `--verified`       | Verified              | A rerun on this machine produced a matching output using the shown comparison method.          |
| **Stale**                 | Diamond                      | `--warn`           | Stale                 | The script, an input, the arguments, or the lockfile changed since this result was produced.   |
| **Unknown**               | Dashed circle with "?"       | neutral            | Unknown               | Needed files or hashes are missing, so validity cannot be established.                         |
| **Incomplete**            | Circle with a gap (≈¾ arc)   | `--warn`           | Incomplete            | The producing run did not finish.                                                              |
| **Failed**                | Square with ×                | `--error`          | Failed                | The producing run exited with an error.                                                        |

Rules:

- "Verified" always shows its comparison method and date: `Verified · byte-identical · 14:02`. Not "Reproducible".
- Never display a single "reproducible" badge. Never imply that Recorded or Environment available is stronger than it is.
- Verified applies to **this machine and environment**; the expanded text says so.

### 3.2 Run lifecycle states (properties of an execution, a different vocabulary)

| State              | Treatment                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Running            | 2 px indeterminate accent line under the panel header + elapsed time in tabular mono. Cancel button always visible. |
| Completed (exit 0) | Neutral check in `--text-2`: `Exited 0 · 2.4 s`. **Not green.**                                                     |
| Cancelled          | Neutral: `Cancelled after 12.1 s`                                                                                   |
| Failed             | `--error` glyph + `Exited 1 · 0.8 s` + link to first error line                                                     |

A completed run does **not** change a result's provenance state beyond "Recorded". Only an explicit verification can.

### 3.3 Evidence chain (provenance view)

Selecting a figure (from the PDF, the paper source, or the output list) opens a compact vertical trace in the secondary pane. It reads top-to-bottom from where the figure is used back to its origins, with a single 1 px rail.

```
 fig2.pdf                                  ◐ Environment available
 ─────────────────────────────────────────────────────────────────
 ┌ Used in      paper/results.tex:42                        Open
 │
 ○ Result       figures/fig2.pdf · sha256 9f3a…c1 · 14:02
 │
 ○ Run #18      Exited 0 · 2.4 s · 14:02
 │              Recorded. Not rerun since.
 ├─ Script      src/make_fig2.py
 │              a41c9e0 + uncommitted changes                  Open
 ├─ Inputs      data/results.csv   sha256 52b1…07   declared
 │              data/config.yaml   sha256 e83d…aa   observed
 ├─ Environment Python 3.12.4 · 41 packages · lock 7d20…  ◐ Available
 └─ Seeds       numpy 42 (declared)

 [ Regenerate… ]   [ Compare with previous run ]
```

When something changed:

```
 ◇ Stale — src/make_fig2.py changed after this run (14:31).
   Regenerate to update. Nothing was run automatically.
```

Details:

- Hashes are shortened (`9f3a…c1`), monospace, click to copy full value.
- Each input shows its **origin tag** (`declared` / `observed`). Observed inputs carry the note "best effort — native reads may be missing" (matches `plan.md` §5.4).
- Uncommitted changes are stated plainly, never hidden behind the commit hash.
- **Regenerate…** opens a plan preview ("What will run": script, args, inputs, environment) before anything executes.
- The chain is selectable text and fully keyboard-navigable (arrow keys move between nodes).

---

## 4. Typography

Typography carries hierarchy; color does not.

| Role                                       | Family                        | Notes                                                                                                                                            |
| ------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **UI**                                     | **Inter** (variable)          | Neutral, highly legible at 12–13 px. OFL-licensed [K]. Fallback: `system-ui, -apple-system, "Segoe UI Variable", "Segoe UI", sans-serif`         |
| **Code, logs, hashes, readouts**           | **JetBrains Mono** (variable) | OFL-licensed [K]. Ligatures **off** by default (logs and diffs must be literal). Fallback: `ui-monospace, "SF Mono", Menlo, Consolas, monospace` |
| **Manuscript prose view** (Markdown/notes) | **Source Serif 4**            | OFL-licensed [K]. Applies only to the optional prose view. LaTeX _source_ is monospace; the compiled PDF uses whatever the document specifies.   |

Chrome and manuscript are deliberately different: the app stays sans and quiet; the paper looks like a paper.

Bundle the three families with notices (feeds the SBOM in `plan.md` §3.4). If bundle size is a concern, subset to Latin + Greek + math-adjacent symbols first.

### Scale (px / line-height)

| Token       | Size / LH   | Weight  | Use                                            |
| ----------- | ----------- | ------- | ---------------------------------------------- |
| `text-xs`   | 11 / 16     | 500     | Status bar, keyboard hints                     |
| `text-sm`   | 12 / 16     | 400–500 | Secondary labels, tabs, panel headers          |
| `text-base` | **13 / 18** | 400     | Default UI (file tree, forms, menus)           |
| `text-md`   | 14 / 20     | 500     | Pane titles, dialog body                       |
| `text-lg`   | 16 / 24     | 600     | Dialog and empty-state titles                  |
| `code`      | 12.5 / 18   | 400     | Editor, terminal, logs (user-adjustable 11–20) |
| `prose`     | 17 / 28     | 400     | Manuscript prose view, ~68 characters per line |

Rules:

- Weights: **400, 500, 600** only. No bold-everywhere, no italics for UI.
- **Tabular numerals** (`font-variant-numeric: tabular-nums`) for all readouts, times, sizes, counts, hashes.
- No uppercase-label styling, no letter-spacing tricks, no text under 11 px.
- Sentence case everywhere. Copy is plain, specific, and unhurried: no exclamation marks, no jokes in errors.

---

## 5. Shape, spacing, elevation, motion, icons

**Grid:** 4 px base. Spacing tokens: 4, 8, 12, 16, 24, 32.

**Row heights (density):** Compact 24 · **Default 28** · Comfortable 32. Applies to tree rows, tabs, menu items, table rows. Minimum pointer target is 24 px (WCAG 2.2).

**Radius:** 4 px controls and tree rows · 6 px popovers and panels' inner wells · 8 px dialogs. Nothing larger. No pill-shaped controls except the segmented control track.

**Borders:** 1 px hairlines separate regions; split-pane handles are drawn as a 1 px line with a 6 px hit area, accent on hover/drag. Controls that need a visible boundary use `--border-strong`.

**Elevation:**

| Level | Where                                      | Light                                       | Dark                                  |
| ----- | ------------------------------------------ | ------------------------------------------- | ------------------------------------- |
| 0     | Panels, editor, tree                       | Flat + hairline                             | Flat + hairline                       |
| 1     | Menus, popovers, tooltips, command palette | `0 6px 20px rgba(20,22,20,.10)` + hairline  | `--bg-elevated` + hairline, no shadow |
| 2     | Dialogs                                    | `0 16px 48px rgba(20,22,20,.16)` + hairline | `--bg-elevated` + hairline, scrim 50% |

No glassmorphism, blur, gradients, or glow anywhere.

**Motion:** 80 ms (hover/press), 120 ms (open/close), 180 ms max (panel resize snap). Easing `cubic-bezier(0.2, 0, 0, 1)`. Only opacity and small translations. Never animate text content or results. Honor `prefers-reduced-motion` (replace with instant state changes). Progress is shown with a thin line and elapsed time, not spinners alone.

**Icons:** One family at one weight: **Lucide**-style [K: ISC license], 16 px grid, 1.5 px stroke, `currentColor`. State glyphs (§3) are custom, drawn on the same grid. **No emoji in the interface.** Icon-only buttons always have a tooltip with shortcut (500 ms delay) and an accessible name.

---

## 6. Layout

Presentation-first, output-centered. The slide navigation and built output stay visible together; source editing is opened only on request.

```
┌──────────────────────────────────────────────────────────────────────┐
│ Kernova Slides   My lecture       Build slide   Build all   Present │ Top bar
├─────────────────┬────────────────────────────────────────────────────┤
│ Slides          │ BUILT OUTPUT                         Ready         │
│ 01  Introduction│                                                │
│ 02  Key idea    │                ┌──────────────────────┐        │
│ 03  Example     │                │                      │        │
│                 │                │   Rendered slide     │        │
│                 │                │                      │        │
│                 │                └──────────────────────┘        │
├─────────────────┴────────────────────────────────────────────────────┤
│ Build log   Problems   Jobs   Toolchain                (resizable)  │
├──────────────────────────────────────────────────────────────────────┤
│ Backend connected       16:9 · Source-first workspace       Find   │
└──────────────────────────────────────────────────────────────────────┘
```

| Region           | Default size           | Behavior                                                                  |
| ---------------- | ---------------------- | ------------------------------------------------------------------------- |
| Title row        | 44 px                  | Kernova Slides identity, project title, command palette, theme, settings  |
| Ribbon           | 79 px, 45 px compact   | Slides, Insert, Build, View, Panels and Present groups; icons at ≤1040 px |
| Slide navigation | 320 px (resizable)     | Ordered slide list and project files                                      |
| Output stage     | Flexible, min 360 px   | Shows the built slide artifact without reader controls or source overlays |
| Build panel      | Collapsed or resizable | Build log, Problems, Jobs and Toolchain; can be hidden and reopened       |
| Status bar       | 28 px                  | Connection state, aspect ratio and command access                         |

**Responsive behavior (window width):**

- ≥ 1280: all regions.
- 1024–1279: sidebar 220, secondary pane 40%.
- 900–1023: slide navigation narrows while the output stage remains primary.
- < 900: sidebar becomes an overlay. Minimum window 800 × 560.

Layouts (pane sizes, build panel visibility and open source files) are remembered per project. Focus mode hides navigation and the build panel, leaving the output stage.

---

## 7. Key surfaces

### 7.1 Explorer

- 28 px rows, 12 px indent, monochrome file icons (no per-language rainbow).
- **Visibility is marked by exception.** Everything is Private by default, so private files carry **no decoration**. Files approved for sharing show a small outline "shared" glyph (tooltip: "Approved for sharing · 52b1…07"). Quiet, and any marker means something.
- Git status: right-aligned letter (`M`, `A`, `D`, `U`) in neutral/ink, `!` in red for conflicts. No green "added".
- Tracked artifacts show their provenance glyph (§3.1) at the row's right edge; untracked files show nothing.

### 7.2 Editor and tabs

- Tabs 32 px; active tab = editor surface + 2 px accent underline. Dirty state = filled dot **and** an accessible "unsaved" name; hot-exit keeps buffers so closing rarely needs a prompt.
- Restricted Mode appears as a **one-line banner** at the top of the editor, not a modal: "Restricted Mode — scripts won't run until you trust this project. **Trust project…**"
- Diagnostics: thin squiggles + gutter marker, never full-line red fills.

### 7.3 Built-output stage

- The active built slide is the main visual surface. Hide native PDF reader chrome; do not add document-reader navigation or editing controls to the stage.
- **Figures are never color-inverted.** Dark theme keeps rendered output true to its source.
- Slide selection and page progression belong to the presentation workflow, not PDF-reader controls.
- On build failure the **last good output stays visible** with a one-line banner: "Last build failed — showing previous output · 2 errors." A source edit after the last build shows a small amber dot + "Preview out of date".

### 7.4 Status bar (instrument readouts)

Monospace, tabular numerals, `text-xs`. Left → right:

`main ●` (branch, dirty marker) · `Python 3.12.4 · managed` · `Compiled 0.84 s` · `Idle` … **right:** `2 problems` · `Private` · `Ln 42, Col 8`

- Every item is clickable and opens the relevant panel or menu.
- A **Jobs** popover (click `Idle`/`Running…`) lists build, run, scan, and export jobs with progress, elapsed time, and Cancel.
- Network activity appears **only** while the user's own action is using the network (e.g., `Fetching TeX packages…`), with an Offline toggle. No background requests, so nothing to surface otherwise.
- `Private` reads `3 files shared` once any approval exists; click opens the Sharing review (§7.6).

### 7.5 Execution panel

- Header: Run/Cancel, Clear, Copy, Wrap, timestamps toggle; elapsed time in tabular mono.
- Output is selectable monospace on `--bg-panel`. ANSI colors map onto muted palette variants (never neon). Search with ⌘F, scroll-lock.
- Large output: `Showing last 50,000 lines · Full log: .kernova/local/logs/run-18.log`.
- Footer line after a run: `Exited 0 · 2.4 s · Recorded run #18` with a link to the figure's provenance.

### 7.6 Sharing / export review (not a toggle)

Visibility is changed through an explicit review, never an ambiguous lock icon.

```
 Export source archive
 ─────────────────────────────────────────────────────────────
 37 files · 4.2 MB                         2 need your attention

 ◇ data/raw_survey.csv   1.9 MB   Private · large file
 ! src/config.py         Possible API key on line 12
   [ Review line ]  [ Exclude from export ]

 ▾ Included (35)   paper/ · figures/ · src/ · refs.bib …
 ▸ Excluded (private) (14)

                                   Cancel   [ Export 35 files ]
```

- The list is exactly what will be written; nothing outside it can be included.
- Including a private file requires an explicit per-file confirmation. Findings are never auto-fixed, removed, or published.
- Approvals show the content hash they apply to; editing a file revokes its approval and says so.

### 7.7 Command palette and quick open

Centered, 560 px, elevation 1, 32 px rows, recent first, shortcuts right-aligned. Prefixes: none = files, `>` commands, `#` labels and citation keys, `@` symbols, `:` line. `#fig:` jumping to a label is a research-specific accelerator.

### 7.8 Settings

Opens as an editor **tab** (not a modal), two-column with search. Sections: Appearance, Editor, LaTeX, Python & Environments, Privacy & Sharing, Git, Keyboard. Each setting: title, one-line description, control. Changed-from-default settings carry a 2 px accent bar and a Reset link.

### 7.9 Empty, loading, and error states

Plain, specific, actionable; no illustrations.

| State              | Copy                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| No project         | "Open a project folder to begin." · Open folder · Import repository                                                                      |
| No figure selected | "Select a figure to see where it came from."                                                                                             |
| Untracked figure   | "This file has no run record. Run the script that produces it from Kernova Slides to start tracking."                                    |
| Build failed       | "Build failed with 2 errors. The previous PDF is shown." · Go to first error                                                             |
| TeX engine missing | "No LaTeX engine is installed. Tectonic (≈48 MB) can be downloaded. Nothing is downloaded until you choose." · Download · Use system TeX |
| Loading            | Thin accent line + readout (`Compiling… 1.2 s`); skeleton rows in lists after 300 ms                                                     |

---

## 8. Interaction

**Default shortcuts** (Mod = ⌘ on macOS, Ctrl elsewhere; all rebindable):

| Action             | Shortcut  | Action                    | Shortcut        |
| ------------------ | --------- | ------------------------- | --------------- |
| Quick open         | Mod+P     | Command palette           | Mod+Shift+P     |
| Toggle sidebar     | Mod+B     | Toggle bottom panel       | Mod+J           |
| Split editor       | Mod+\     | Project search            | Mod+Shift+F     |
| Compile            | Mod+Enter | Run current script        | Mod+Shift+Enter |
| Cancel running job | Mod+.     | Show provenance at cursor | Mod+Alt+P       |
| Source → PDF       | Mod+Alt+J | Cycle regions             | F6              |
| Focus mode         | Mod+K, Z  | Settings                  | Mod+,           |

**Confirmation policy — undo first, dialogs only when something leaves the project or can't be reverted:**

| Action                          | Treatment                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Delete / rename / move          | Immediate; trash + toast with **Undo** (8 s)                                                              |
| Regenerate a figure             | Inline "what will run" preview, then Run. Previous result is kept as a run record, so no overwrite prompt |
| Run script in untrusted project | One-time Trust flow, stored in app data                                                                   |
| Install dependencies            | Review panel with exact command, packages, index; explicit Install                                        |
| Discard uncommitted changes     | Dialog naming the files (irreversible)                                                                    |
| Share/export private files      | Per-file explicit confirmation (§7.6)                                                                     |
| Push to remote                  | Review sheet of commits/files, then explicit Send                                                         |
| Close with unsaved buffers      | Hot exit; no prompt                                                                                       |

**Feedback and recovery:** every long job shows progress + elapsed time + Cancel; cancel is always one keystroke; errors appear in context (diagnostics, panel footer) rather than as toast piles. Toasts are for completed undoable actions only. No onboarding tour; first run is a single guided setup for toolchains.

---

## 9. Accessibility (target WCAG 2.2 AA)

- **Contrast:** text ≥ 4.5:1 and control boundaries ≥ 3:1 in both themes (values in §2). A CI check enforces it (§10).
- **Not color alone:** every state = glyph + label + color; readable in grayscale.
- **Focus:** always-visible 2 px accent ring with 1 px offset on keyboard focus; logical order across regions; F6 cycles regions.
- **Keyboard:** tree (roving tabindex, arrows, type-ahead), tabs, split-pane resize (focus handle + arrow keys), palette, dialogs with focus trap and Esc.
- **Screen readers:** ARIA roles for tree/tablist/status; build/run results via polite live region, failures via assertive; state glyphs expose "Verified: a rerun matched using byte comparison".
- **Targets and scale:** ≥ 24 px targets; UI scale 90–150%; layout holds at 200% zoom; text-spacing overrides tolerated.
- **Motion:** respects reduced motion.
- **Themes:** Paper, Graphite, follow-system. A dedicated high-contrast theme is an open question (§12).
- Test with VoiceOver and NVDA on the critical flows (open → edit → compile → run → provenance → export).

---

## 10. Implementation guidance

Aligned with `plan.md`: no new frontend framework. Stay on React + TypeScript + Vite. If the Oleafly fork goes ahead, it already uses Tailwind CSS [V], so tokens plug into the existing styling.

**Token architecture (three tiers):** primitives (raw ramps) → semantic (`--bg-*`, `--text-*`, `--accent*`, `--verified`, …) → component tokens. Themes switch on `:root[data-theme="paper" | "graphite"]`; `system` follows `prefers-color-scheme`. Tailwind's theme maps to the variables, so components never hard-code hex values.

**Component library:** build ~16 primitives on a headless accessible base (Radix Primitives or React Aria are candidates [K]; decide in ADR-014) and style with tokens only:
Button (primary/secondary/ghost), IconButton, Input, Select, Segmented control, Checkbox/Switch (never used for visibility), Tabs, Tree row, Split pane, Menu/Popover, Tooltip, Dialog, Toast, Command palette, Disclosure, **StatusGlyph**, **ReadoutRow** (label + tabular mono value + origin tag).

**Quality gates in CI:**

1. **Contrast check** over token files (the script used for §2): fails on text < 4.5:1 or control boundary < 3:1, both themes.
2. **Visual regression:** screenshots per theme for each key screen with bundled fonts and fixed window sizes.
3. **axe-core** on key screens; keyboard-path E2E for the 10-step workflow.
4. **Component gallery** (dev-only page) rendering every component in every state × both themes.

**Rollout, tied to plan milestones:**

| Step | Work                                                                                | Lands with |
| ---- | ----------------------------------------------------------------------------------- | ---------- |
| T1   | Tokens, both themes, fonts, type scale, contrast CI                                 | S1         |
| T2   | Primitives + StatusGlyph + gallery                                                  | S1–S2      |
| T3   | Shell: layout regions, status bar, command palette, split panes, layout persistence | S2         |
| T4   | Explorer, editor tabs, PDF bench, diagnostics                                       | S2 / D1–D2 |
| T5   | Execution panel + Jobs popover                                                      | S3 / D3    |
| T6   | Provenance evidence chain + Regenerate preview                                      | S4–S5      |
| T7   | Sharing/export review, Restricted Mode banner, Trust flow                           | S6 / D5    |
| T8   | Settings tab, polish pass, a11y audit, 8-hour dogfood                               | D6         |

**M0 UI audit (before any restyle):** inventory existing components and hard-coded colors, font loading, how current layout maps to the five regions, keyboard/a11y gaps, and what the Oleafly UI contains that the plan removes (AI panels, template gallery, resume/ATS tools). Preserve what works; replace only what conflicts with this system.

---

## 11. Design acceptance test

Before accepting any screen:

1. Does it help a researcher concentrate?
2. Is the most important information immediately apparent?
3. Is it calm without feeling empty?
4. Is technical information precise and understandable?
5. Does it separate **recorded facts from assumptions**?
6. Could any state be mistaken for something stronger than it is?
7. Is green used for anything other than Verified?
8. Is every state still legible in grayscale?
9. Does it work with the keyboard alone, at 200% zoom, and at 800 px wide?
10. Are Paper and Graphite equally finished?
11. Does it look coherent next to every other screen?
12. Does it survive an **eight-hour session on a real project** (judged by use, not screenshots)?

---

## 12. Open questions

1. **Accent hue.** Ink blue (proposed) vs. a graphite-only neutral accent (more Apple, less Linear). Recommend a two-hour mock of both before locking.
2. **UI font.** Bundle Inter everywhere (consistent density) vs. system font per OS (more native). Proposed: Inter.
3. **Window chrome** on Windows/Linux: native frame (proposed for MVP) vs. custom.
4. **High-contrast theme:** ship in MVP or post-MVP?
5. **Icon family:** Lucide vs. Phosphor; **mono font:** JetBrains Mono vs. IBM Plex Mono vs. Geist Mono.
6. **Verified across machines** (post-MVP): how to display "verified on another environment" without implying general reproducibility.
7. All font and icon licenses tagged [K] must be re-verified and added to the SBOM.

---

## Appendix — Token starter (CSS)

```css
:root[data-theme='paper'] {
  --bg-app: #f5f5f1;
  --bg-panel: #fafaf8;
  --bg-editor: #ffffff;
  --bg-sunken: #ecece7;
  --bg-hover: rgba(31, 34, 32, 0.05);
  --bg-active: rgba(31, 34, 32, 0.08);
  --border-hairline: #deded8;
  --border-strong: #8a8c84;
  --text-1: #1f2220;
  --text-2: #5a5e58;
  --text-3: #6b6f68;
  --accent: #3d52c9;
  --accent-solid: #3d52c9;
  --accent-solid-hover: #3143ad;
  --accent-tint: #e8ebfa;
  --selection: #d4d9f5;
  --verified: #2b7a4b;
  --verified-tint: #e4f2ea;
  --warn: #8f5e00;
  --warn-tint: #fbf1dc;
  --error: #b42f2f;
  --error-tint: #fbe6e4;
}
:root[data-theme='graphite'] {
  --bg-app: #141614;
  --bg-panel: #181a17;
  --bg-editor: #1b1d1a;
  --bg-elevated: #232622;
  --bg-sunken: #101210;
  --bg-hover: rgba(228, 230, 224, 0.06);
  --bg-active: rgba(228, 230, 224, 0.1);
  --border-hairline: #2e312c;
  --border-strong: #6b7065;
  --text-1: #e4e6e0;
  --text-2: #a2a79c;
  --text-3: #8a8f84;
  --accent: #8c9bff;
  --accent-solid: #4f5fd9;
  --accent-solid-hover: #4553c4;
  --accent-tint: #23283f;
  --selection: #2f3659;
  --verified: #5db583;
  --verified-tint: #1f2e25;
  --warn: #d9a441;
  --warn-tint: #33291a;
  --error: #ef7a72;
  --error-tint: #352120;
}
```
