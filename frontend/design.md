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

What I kept: a light "Paper" theme (now cool neutral), graphite dark theme, a slide-navigation rail, large output stage, collapsible build panel, thin borders, minimal motion, typography-led hierarchy, and no dashboards/glass/gradients.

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

`src/styles/tokens.css` is the source of truth. The tables below and the appendix
list its values; change them together.

Contrast figures use the WCAG 2.x relative-luminance formula and are rounded
down. They validate the numbers, not the _feel_; the palette still needs
on-device review (see §11).

### 2.1 Rules of meaning

| Color                 | Meaning (only)                                                                      | Never used for                                                     |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Ink blue** (accent) | Focus, selection, primary action, links, "environment available", active navigation | Success claims                                                     |
| **Green**             | **Verified** reproduction (and nothing else)                                        | Run exit 0, git "added", generic success toasts, decoration        |
| **Amber**             | Needs review: stale, incomplete, uncertain, large-file or sensitive-file warning    | Decoration, "modified"                                             |
| **Red**               | Failure or a real security concern (secret found, conflict, failed run)             | Destructive-button styling by default (use neutral + confirm text) |
| **Neutral grays**     | Everything else, including successful but unverified runs and recorded state        | —                                                                  |

### 2.2 Light theme — "Paper"

Cool, near-neutral greys. White is kept for the slide, the editor and raised surfaces.

| Token                                   | Value                                               | Notes                                                                        |
| --------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `--bg-app`                              | `#EEF0F3`                                           | Window behind the panels                                                     |
| `--bg-panel`                            | `#FAFBFC`                                           | Title bar, slide pane, notes, console, status bar                            |
| `--bg-editor`                           | `#FFFFFF`                                           | Source editor and inputs                                                     |
| `--bg-elevated`                         | `#FFFFFF`                                           | Ribbon panel, menus, popovers, dialogs                                       |
| `--bg-sunken`                           | `#E4E6EB`                                           | Slide stage and wells                                                        |
| `--bg-hover` / `--bg-active`            | `rgba(22, 26, 48, 0.055)` / `rgba(22, 26, 48, 0.1)` | Hover / pressed                                                              |
| `--bg-overlay`                          | `rgba(22, 24, 34, 0.42)`                            | Dialog scrim                                                                 |
| `--border-hairline`                     | `#DFE1E6`                                           | Dividers (decorative, 1.30:1 on editor; never the only boundary of an input) |
| `--border-subtle`                       | `#CFD2D9`                                           | Buttons and floating surfaces (1.51:1 on editor; decorative)                 |
| `--border-strong`                       | `#7C808C`                                           | Input and control boundaries: 3.94:1 editor · 3.94:1 elevated · 3.45:1 app   |
| `--text-1`                              | `#1B1C21`                                           | 17.00:1 editor · 16.41:1 panel · 13.62:1 sunken                              |
| `--text-2`                              | `#4A4E59`                                           | 8.31:1 editor · 8.02:1 panel · 6.65:1 sunken                                 |
| `--text-3`                              | `#595E69`                                           | 6.50:1 editor · 6.27:1 panel · 5.20:1 sunken                                 |
| `--accent`                              | `#3D52C9`                                           | 6.46:1 editor; text, links, focus                                            |
| `--accent-solid` / `-hover` / `-active` | `#3D52C9` / `#3143AD` / `#283894`                   | White text: 6.46:1 / 8.27:1 / 10.07:1                                        |
| `--accent-tint`                         | `#E8EBFA`                                           | Accent text on it: 5.44:1                                                    |
| `--selection`                           | `#D4D9F5`                                           | Text on it: 12.18:1                                                          |
| `--verified` / tint                     | `#1F7045` / `#E2F3E9`                               | 6.06:1 editor · 5.26:1 on tint                                               |
| `--warn` / tint                         | `#825200` / `#FCF1DA`                               | 6.65:1 editor · 5.93:1 on tint                                               |
| `--error` / tint                        | `#B02A2A` / `#FBE7E6`                               | 6.54:1 editor · 5.50:1 on tint                                               |
| `--info` / tint                         | `#3D52C9` / `#E8EBFA`                               | 6.46:1 editor · 5.44:1 on tint                                               |

### 2.3 Dark theme — "Graphite"

| Token                                   | Value                                                     | Notes                                                                        |
| --------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `--bg-app`                              | `#17181B`                                                 | Window behind the panels                                                     |
| `--bg-panel`                            | `#1E1F23`                                                 | Title bar, slide pane, notes, console, status bar                            |
| `--bg-editor`                           | `#191A1E`                                                 | Source editor and inputs                                                     |
| `--bg-elevated`                         | `#272930`                                                 | Ribbon panel, menus, popovers, dialogs                                       |
| `--bg-sunken`                           | `#101113`                                                 | Slide stage and wells                                                        |
| `--bg-hover` / `--bg-active`            | `rgba(226, 229, 244, 0.07)` / `rgba(226, 229, 244, 0.12)` | Hover / pressed                                                              |
| `--bg-overlay`                          | `rgba(6, 7, 10, 0.64)`                                    | Dialog scrim                                                                 |
| `--border-hairline`                     | `#2F3138`                                                 | Dividers (decorative, 1.33:1 on editor; never the only boundary of an input) |
| `--border-subtle`                       | `#3C3F48`                                                 | Buttons and floating surfaces (1.65:1 on editor; decorative)                 |
| `--border-strong`                       | `#737888`                                                 | Input and control boundaries: 3.95:1 editor · 3.29:1 elevated · 4.03:1 app   |
| `--text-1`                              | `#ECEEF2`                                                 | 14.96:1 editor · 14.17:1 panel · 16.26:1 sunken                              |
| `--text-2`                              | `#B3B7C2`                                                 | 8.66:1 editor · 8.20:1 panel · 9.41:1 sunken                                 |
| `--text-3`                              | `#9EA3B0`                                                 | 6.88:1 editor · 6.52:1 panel · 7.48:1 sunken                                 |
| `--accent`                              | `#9DAAFF`                                                 | 7.97:1 editor; text, links, focus                                            |
| `--accent-solid` / `-hover` / `-active` | `#4F5FD9` / `#4553C4` / `#3B48AD`                         | White text: 5.28:1 / 6.38:1 / 7.73:1                                         |
| `--accent-tint`                         | `#262B45`                                                 | Accent text on it: 6.35:1                                                    |
| `--selection`                           | `#2F3659`                                                 | Text on it: 10.08:1                                                          |
| `--verified` / tint                     | `#5DB583` / `#1C3026`                                     | 6.95:1 editor · 5.60:1 on tint                                               |
| `--warn` / tint                         | `#E0AE52` / `#332A18`                                     | 8.56:1 editor · 6.96:1 on tint                                               |
| `--error` / tint                        | `#F4857D` / `#3A2123`                                     | 7.03:1 editor · 5.97:1 on tint                                               |
| `--info` / tint                         | `#9DAAFF` / `#262B45`                                     | 7.97:1 editor · 6.35:1 on tint                                               |

Both themes use the same hues. In the dark theme, surfaces get lighter as they rise, with a hairline and a soft shadow on floating layers.

### 2.4 Syntax colors (code editor)

Restrained: a few hues, no neon. All ≥5:1 on the editor surface in both themes. The hex values live in `src/features/source/source.css`.

| Role                       | Light             | Dark              |
| -------------------------- | ----------------- | ----------------- |
| Keyword                    | `#8530A8` (7.03)  | `#C9A2F5` (8.25)  |
| String (`--syntax-string`) | `#1F6F66` (5.95)  | `#7CC7B8` (8.87)  |
| Number / constant          | `#94520A` (6.05)  | `#E2B36B` (9.01)  |
| Function                   | `#14637F` (6.72)  | `#7CC4E0` (8.96)  |
| LaTeX command              | `--accent` (6.46) | `--accent` (7.97) |
| Type / environment         | `#7A5800` (6.51)  | `#E6C87D` (10.69) |
| Comment                    | `--text-3` (6.50) | `--text-3` (6.88) |
| Operator / punctuation     | `--text-2` (8.31) | `--text-2` (8.66) |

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

| Token            | Size   | Weight  | Use                                             |
| ---------------- | ------ | ------- | ----------------------------------------------- |
| `--font-size-xs` | 11     | 400–500 | Status bar, ribbon group labels, keyboard hints |
| `--font-size-sm` | 12     | 400–500 | Ribbon buttons, secondary labels, console tabs  |
| `--font-size-md` | **13** | 400–600 | Default UI, ribbon tabs, document name, notes   |
| `--font-size-lg` | 15     | 600     | Dialog titles                                   |
| `--font-size-xl` | 20     | 600     | Presentation title in the File view             |

Rules:

- Weights: **400, 500, 600** only. No bold-everywhere, no italics for UI.
- **Tabular numerals** (`font-variant-numeric: tabular-nums`) for all readouts, times, sizes, counts, hashes.
- No uppercase-label styling, no letter-spacing tricks, no text under 11 px.
- Sentence case everywhere. Copy is plain, specific, and unhurried: no exclamation marks, no jokes in errors.

---

## 5. Shape, spacing, elevation, motion, icons

**Grid:** 4 px base. Spacing tokens: 4, 8, 12, 16, 24, 32, 48, 64.

**Row heights (density):** Compact 24 · **Default 28** · Comfortable 32. Applies to tree rows, tabs, menu items, table rows. Minimum pointer target is 24 px (WCAG 2.2).

**Radius:** 4 px controls and tree rows · 6 px popovers and panels' inner wells · 8 px dialogs. Nothing larger. No pill-shaped controls except the segmented control track.

**Borders:** 1 px hairlines separate regions; split-pane handles are drawn as a 1 px line with a 6 px hit area, accent on hover/drag. Controls that need a visible boundary use `--border-strong`.

**Elevation:**

| Level | Where                                                | Light                                                                  | Dark                                                            |
| ----- | ---------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| 0     | Panels, editor, ribbon                               | Flat + hairline                                                        | Flat + hairline                                                 |
| 1     | Secondary buttons, segmented control (`--shadow-sm`) | `0 1px 2px rgba(20, 22, 40, 0.07)`                                     | `0 1px 2px rgba(0, 0, 0, 0.3)`                                  |
| 2     | Tooltips (`--shadow-md`)                             | `0 4px 12px rgba(20, 22, 40, 0.08), 0 1px 3px rgba(20, 22, 40, 0.06)`  | `0 4px 12px rgba(0, 0, 0, 0.32), 0 1px 3px rgba(0, 0, 0, 0.3)`  |
| 3     | Menus, dialogs, toasts (`--shadow-popover`)          | `0 16px 40px rgba(20, 22, 40, 0.18), 0 2px 8px rgba(20, 22, 40, 0.08)` | `0 16px 40px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.36)` |

No glassmorphism, blur, gradients, or glow anywhere.

**Motion:** 80 ms (hover/press), 120 ms (open/close), 180 ms max (panel resize snap). Easing `cubic-bezier(0.2, 0, 0, 1)`. Only opacity and small translations. Never animate text content or results. Honor `prefers-reduced-motion` (replace with instant state changes). Progress is shown with a thin line and elapsed time, not spinners alone.

**Icons:** One family at one weight: **Lucide**-style [K: ISC license], 16 px grid, 1.5 px stroke, `currentColor`. State glyphs (§3) are custom, drawn on the same grid. **No emoji in the interface.** Icon-only buttons always have a tooltip with shortcut (500 ms delay) and an accessible name.

**Brand:** the mark is a slide cut into panes by a K whose arms are one parabola. It is one flat colour, the accent, so it never borrows the green reserved for Verified. The app shows it as a tile (`BrandMark`, `--accent-solid` with a white K). Assets and usage rules are in `public/README.txt`; regenerate them with `node scripts/brand-assets.mjs`.

---

## 6. Layout

Presentation-first. The slide is the centre of the window, its source sits beside it, and speaker notes sit below it. The arrangement follows desktop presentation editors so that it needs no introduction; the source pane is what makes it this product.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ▲ │ Save Undo Redo  My lecture · Saved   [ Search commands ]  ◐  ⚙   │ Title bar
│ File  Home  Insert  Build  Slide Show  View  Help   Export  Present ^│ Tabs
│ New slide  Video…  Duplicate…  │ Snippet… │ Build slide  Build all … │ Ribbon
├────────────┬──────────────────────────────────┬──────────────────────┤
│ 1 [thumb]  │                                  │ Introduction         │
│ 2 [thumb]  │          Rendered slide          │ \begin{frame}        │
│ 3 [thumb]  │                                  │ …                    │
│            ├──────────────────────────────────┤                      │
│            │ Add speaker notes                │                      │
├────────────┴──────────────────────────────────┴──────────────────────┤
│ Build log   Problems   Jobs   Toolchain                 (resizable)  │
├──────────────────────────────────────────────────────────────────────┤
│ Slide 1 of 3  ● Ready   Beamer · pdfLaTeX  Notes  views  − ──●── +   │ Status bar
└──────────────────────────────────────────────────────────────────────┘
```

| Region      | Default size             | Behavior                                                                                                                          |
| ----------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Title bar   | 44 px                    | Home, quick access (save, undo, redo), name and save state, command search, theme, settings                                       |
| Ribbon      | 32 px tabs + 96 px panel | One panel per tab. Collapses with Ctrl+F1, the chevron or a double-click on a tab; the choice is remembered                       |
| Slide pane  | 14 % (min 200 px)        | Numbered 120 px thumbnails, about five at 900 px high; sections, drag to reorder, right-click menu; project files on a second tab |
| Slide stage | 50 % (min 35 %)          | The built slide, fitted or zoomed 50–300 %                                                                                        |
| Notes       | 84 px (min 48 px)        | Speaker notes of the selected slide; can be hidden                                                                                |
| Source      | 36 % (min 24 %)          | Source editor. Views are named Split, Source and Slide everywhere                                                                 |
| Build panel | Resizable                | Build log, Problems, Jobs and Toolchain; can be hidden                                                                            |
| Status bar  | 28 px                    | Slide position, build state, problems, engine, notes, view switcher, slide show and zoom                                          |

**Ribbon rules**

- Every button does something real now. If the backend cannot do it, it is not on the ribbon.
- A tab holds one kind of work. Home repeats only the most used actions from other tabs.
- One or two large buttons per group, then stacks of up to three small ones. Every group has a label.
- Toggles use `aria-pressed` with the accent border and tint. Present is the only filled button.
- File opens a full-window view of file actions and facts about the presentation. Escape returns to the slide.

**State rules**

- "Saved" covers source files and speaker notes. Text still waiting to be written counts as unsaved.
- Slide status in the pane is an icon with a text alternative and tooltip. The status bar spells it out.
- Interactive slides run live. They show "Live", never "Never built", and their build actions are disabled with the reason.
- Problem counts include errors and warnings, not notes.
- The build log follows new lines only while it is scrolled to the end.

- The slide show starts from the beginning (Present, F5) or from the current slide (status bar, Shift+F5). If the current slide is filtered out or has no output, the show opens on the next available slide, or the last one before it, and the preflight says so.

**Responsive behavior (window width):**

- ≥ 1241: all regions, with the command search centred.
- 1041–1240: shorter command search at the right.
- ≤ 1040: command search becomes an icon; the project path leaves the status bar.
- ≤ 980: duplicate, delete and move buttons drop their captions. All of Home still fits on one row at 850.

Pane sizes and the visibility of the ribbon, notes and build panel are remembered.

---

## 7. Key surfaces

### 7.1 Explorer

- 28 px rows, 12 px indent, monochrome file icons (no per-language rainbow).
- **Visibility is marked by exception.** Everything is Private by default, so private files carry **no decoration**. Files approved for sharing show a small outline "shared" glyph (tooltip: "Approved for sharing · 52b1…07"). Quiet, and any marker means something.
- Git status: right-aligned letter (`M`, `A`, `D`, `U`) in neutral/ink, `!` in red for conflicts. No green "added".
- Tracked artifacts show their provenance glyph (§3.1) at the row's right edge; untracked files show nothing.

### 7.2 Editor and tabs

- Tabs 35 px; active tab = editor surface + 2 px accent line on top. Dirty state = filled dot **and** an accessible "unsaved" name; hot-exit keeps buffers so closing rarely needs a prompt.
- A tab opened from the slide pane carries the slide title. Selecting another slide reuses that tab unless it has unsaved edits.
- Files keep their own line endings. Opening, switching view or closing never writes a file.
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
| Collapse ribbon    | Ctrl+F1   | Settings                  | Mod+,           |
| Move slide         | Alt+↑ / ↓ | Slide menu                | Shift+F10       |
| Show from start    | F5        | Show from current slide   | Shift+F5        |

F5 replaces browser reload only in the workspace with a project open, including while a dialog is open. Mod+R still reloads, behind the unsaved-work warning.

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

Colors and shadows from `src/styles/tokens.css`.

```css
:root[data-theme='paper'] {
  color-scheme: light;
  --bg-app: #eef0f3;
  --bg-panel: #fafbfc;
  --bg-editor: #ffffff;
  --bg-elevated: #ffffff;
  --bg-sunken: #e4e6eb;
  --bg-overlay: rgba(22, 24, 34, 0.42);
  --bg-hover: rgba(22, 26, 48, 0.055);
  --bg-active: rgba(22, 26, 48, 0.1);
  --border-hairline: #dfe1e6;
  --border-subtle: #cfd2d9;
  --border-strong: #7c808c;
  --text-1: #1b1c21;
  --text-2: #4a4e59;
  --text-3: #595e69;
  --accent: #3d52c9;
  --accent-solid: #3d52c9;
  --accent-solid-hover: #3143ad;
  --accent-solid-active: #283894;
  --accent-tint: #e8ebfa;
  --selection: #d4d9f5;
  --verified: #1f7045;
  --verified-tint: #e2f3e9;
  --warn: #825200;
  --warn-tint: #fcf1da;
  --error: #b02a2a;
  --error-tint: #fbe7e6;
  --info: #3d52c9;
  --info-tint: #e8ebfa;
  --syntax-string: #1f6f66;
  --shadow-sm: 0 1px 2px rgba(20, 22, 40, 0.07);
  --shadow-md:
    0 4px 12px rgba(20, 22, 40, 0.08), 0 1px 3px rgba(20, 22, 40, 0.06);
  --shadow-popover:
    0 16px 40px rgba(20, 22, 40, 0.18), 0 2px 8px rgba(20, 22, 40, 0.08);
}
:root[data-theme='graphite'] {
  color-scheme: dark;
  --bg-app: #17181b;
  --bg-panel: #1e1f23;
  --bg-editor: #191a1e;
  --bg-elevated: #272930;
  --bg-sunken: #101113;
  --bg-overlay: rgba(6, 7, 10, 0.64);
  --bg-hover: rgba(226, 229, 244, 0.07);
  --bg-active: rgba(226, 229, 244, 0.12);
  --border-hairline: #2f3138;
  --border-subtle: #3c3f48;
  --border-strong: #737888;
  --text-1: #eceef2;
  --text-2: #b3b7c2;
  --text-3: #9ea3b0;
  --accent: #9daaff;
  --accent-solid: #4f5fd9;
  --accent-solid-hover: #4553c4;
  --accent-solid-active: #3b48ad;
  --accent-tint: #262b45;
  --selection: #2f3659;
  --verified: #5db583;
  --verified-tint: #1c3026;
  --warn: #e0ae52;
  --warn-tint: #332a18;
  --error: #f4857d;
  --error-tint: #3a2123;
  --info: #9daaff;
  --info-tint: #262b45;
  --syntax-string: #7cc7b8;
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
  --shadow-md: 0 4px 12px rgba(0, 0, 0, 0.32), 0 1px 3px rgba(0, 0, 0, 0.3);
  --shadow-popover:
    0 16px 40px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.36);
}
```
