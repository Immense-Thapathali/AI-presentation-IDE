/**
 * Every keyboard command. Screens supply the handlers (see `manager.ts`);
 * users can rebind any command that is not `fixed` (see `bindings.ts`).
 *
 * `workspace` and `presenter` commands work wherever their handler is mounted;
 * `navigator` and `editor` also need the focus to be inside that area.
 */
export type CommandContext =
  | 'global'
  | 'workspace'
  | 'navigator'
  | 'editor'
  | 'presenter'
  | 'presenterView'

export interface CommandDefinition {
  name: string
  description: string
  group: string
  context: CommandContext
  /** Windows and Linux shortcuts. */
  keys: string[]
  /** macOS shortcuts; the Windows and Linux ones by default. */
  mac?: string[]
  /** Runs while a text field or the source editor has the focus. */
  input?: boolean
  /** Runs while a dialog or menu is open. */
  dialog?: boolean
  /** Runs before the focused widget sees the key. */
  capture?: boolean
  /** Runs again while the key is held. */
  repeat?: boolean
  anyShift?: boolean
  fixed?: boolean
}

type Options = Partial<CommandDefinition>
const command =
  (group: string, context: CommandContext) =>
  (
    name: string,
    keys: string[],
    description: string,
    options: Options = {},
  ): CommandDefinition => ({
    group,
    context,
    name,
    keys,
    description,
    ...options,
  })

const file = command('File', 'global')
const app = command('General', 'global')
const slides = command('Slides', 'workspace')
const navigator = command('Slides', 'navigator')
const view = command('View', 'workspace')
const build = command('Build', 'workspace')
const present = command('Slide show', 'workspace')
const formatting = command('Text formatting (source editor)', 'editor')
// Before the editor's own keymap, which also binds some of these.
const text = (name: string, keys: string[], description: string) =>
  formatting(name, keys, description, { capture: true })
const show = command('Slide show', 'presenter')
const monitor = command('Presenter view', 'presenterView')

const typing = { input: true }
const repeat = { repeat: true }
const anyShift = { anyShift: true }
const starting = { input: true, dialog: true, capture: true }
const next = ['ArrowRight', 'ArrowDown', 'PageDown', 'Space', 'Enter', 'N']
const previous = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'P']
const step = { repeat: true, anyShift: true }

const definitions = {
  'file.new': file(
    'New project',
    ['Mod+N', 'Alt+N'],
    'Go to the start page to create a project.',
    typing,
  ),
  'file.open': file('Open', ['Mod+O'], 'Open a presentation or project.', {
    input: true,
    capture: true,
  }),
  'file.save': file('Save', ['Mod+S'], 'Save the presentation.', starting),
  'file.saveAs': file(
    'Save As',
    ['Mod+Shift+S'],
    'Save a separate copy.',
    starting,
  ),
  'file.export': file(
    'Export PDF',
    ['Mod+Shift+E'],
    'Open the export dialog. In the source editor this aligns centre instead.',
    typing,
  ),
  'app.preferences': file('Preferences', ['Mod+,'], 'Open settings.', typing),

  'palette.open': app(
    'Command palette',
    ['Mod+Shift+P', 'Mod+K'],
    'Search and run commands.',
    { input: true, dialog: true },
  ),
  'palette.switcher': app(
    'Go to slide by title',
    ['Mod+P'],
    'Quick slide switcher.',
    starting,
  ),
  'search.project': app(
    'Search saved project files',
    ['Mod+Shift+F'],
    'Search the text of every saved file.',
    { input: true, dialog: true },
  ),
  'help.shortcuts': app(
    'Keyboard shortcuts',
    ['?', 'Mod+/'],
    'Search and change shortcuts.',
  ),

  'slide.new': slides('New slide', ['Mod+M'], 'Add a text slide.', {
    mac: ['Ctrl+M'],
  }),
  'slide.duplicate': slides(
    'Duplicate slide',
    ['Mod+D'],
    'Duplicate the selected slides.',
  ),
  'slide.delete': slides(
    'Delete slide',
    ['Delete'],
    'Delete the selected slides.',
    { mac: ['Delete', 'Backspace'] },
  ),
  'slide.selectAll': navigator(
    'Select all slides',
    ['Mod+A'],
    'Select every slide in the navigator.',
  ),
  'slide.moveUp': slides(
    'Move slide up',
    ['Mod+ArrowUp', 'Alt+ArrowUp'],
    'Move the selected slides earlier.',
    repeat,
  ),
  'slide.moveDown': slides(
    'Move slide down',
    ['Mod+ArrowDown', 'Alt+ArrowDown'],
    'Move the selected slides later.',
    repeat,
  ),
  'slide.previous': slides(
    'Previous slide',
    ['PageUp'],
    'Select the previous slide.',
    repeat,
  ),
  'slide.next': slides(
    'Next slide',
    ['PageDown'],
    'Select the next slide.',
    repeat,
  ),
  'slide.first': slides('First slide', ['Home'], 'Select the first slide.'),
  'slide.last': slides('Last slide', ['End'], 'Select the last slide.'),
  'navigator.up': navigator(
    'Select slide above',
    ['ArrowUp'],
    'Move the navigator selection up.',
    repeat,
  ),
  'navigator.down': navigator(
    'Select slide below',
    ['ArrowDown'],
    'Move the navigator selection down.',
    repeat,
  ),
  'navigator.extendUp': navigator(
    'Extend selection up',
    ['Shift+ArrowUp'],
    'Add the slide above to the selection.',
    repeat,
  ),
  'navigator.extendDown': navigator(
    'Extend selection down',
    ['Shift+ArrowDown'],
    'Add the slide below to the selection.',
    repeat,
  ),
  'edit.copy': slides('Copy slides', ['Mod+C'], 'Copy the selected slides.'),
  'edit.cut': slides('Cut slides', ['Mod+X'], 'Move slides on the next paste.'),
  'edit.paste': slides('Paste slides', ['Mod+V'], 'Paste after the selection.'),
  'edit.undo': slides('Undo', ['Mod+Z'], 'Undo the last slide change.'),
  'edit.redo': slides(
    'Redo',
    ['Mod+Shift+Z', 'Mod+Y'],
    'Redo the last undone slide change.',
  ),
  'selection.clear': slides(
    'Clear selection',
    ['Escape'],
    'Keep only the current slide selected.',
  ),

  'view.zoomIn': view(
    'Zoom in',
    ['Mod+=', 'Mod+Shift+=', 'Mod+plus'],
    'Zoom the slide preview.',
    { input: true, repeat: true },
  ),
  'view.zoomOut': view('Zoom out', ['Mod+-'], 'Zoom the slide preview.', {
    input: true,
    repeat: true,
  }),
  'view.zoomFit': view(
    'Fit slide to window',
    ['Mod+0'],
    'Reset the preview zoom.',
    typing,
  ),
  'view.ai': view(
    'AI assistant',
    ['Mod+J'],
    'Show or hide the assistant.',
    typing,
  ),
  'view.console': view(
    'Build console',
    ['Ctrl+`'],
    'Show or hide the build console.',
    typing,
  ),
  'view.toolchain': view(
    'Toolchain health',
    ['Mod+Shift+H'],
    'Show the toolchain health tab.',
    typing,
  ),
  'view.diagnostics': view(
    'Diagnostics',
    ['Mod+Shift+D'],
    'Show build problems.',
    typing,
  ),
  'view.ribbon': view(
    'Collapse or expand the ribbon',
    ['Ctrl+F1'],
    'Toggle the ribbon.',
    typing,
  ),

  'build.slide': build(
    'Build slide',
    ['Mod+Enter'],
    'Build the selected slide.',
    { input: true, capture: true },
  ),
  'build.all': build(
    'Build all',
    ['Mod+Shift+B'],
    'Build every slide.',
    typing,
  ),
  'present.start': present(
    'Present from beginning',
    ['F5'],
    'Start the slide show.',
    starting,
  ),
  'present.current': present(
    'Present from current slide',
    ['Shift+F5'],
    'Start the show at the selected slide.',
    starting,
  ),

  'format.bold': text('Bold', ['Mod+B'], 'Wrap the selection in bold markup.'),
  'format.italic': text('Italic', ['Mod+I'], 'Wrap in italic markup.'),
  'format.underline': text('Underline', ['Mod+U'], 'Wrap in underline markup.'),
  'format.alignLeft': text(
    'Align left',
    ['Mod+Shift+L'],
    'Wrap in a left-aligned block.',
  ),
  'format.alignCenter': text(
    'Align centre',
    ['Mod+Shift+E'],
    'Wrap in a centred block.',
  ),
  'format.alignRight': text(
    'Align right',
    ['Mod+Shift+R'],
    'Wrap in a right-aligned block.',
  ),

  'presenter.next': show(
    'Next step (starts a waiting video first)',
    next,
    'Advance the show.',
    step,
  ),
  'presenter.previous': show('Previous step', previous, 'Go back.', step),
  'presenter.first': show('First step', ['Home'], 'Go to the start.', anyShift),
  'presenter.last': show('Last step', ['End'], 'Go to the end.', anyShift),
  'presenter.digit': show(
    'Go to slide number (then Enter)',
    ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    'Type a slide number.',
    { fixed: true },
  ),
  'presenter.jump': show(
    'Jump to slide',
    ['G'],
    'Choose from a list.',
    anyShift,
  ),
  'presenter.black': show(
    'Black screen',
    ['B', '.'],
    'Blank the screen.',
    anyShift,
  ),
  'presenter.white': show(
    'White screen',
    ['W', ','],
    'Blank the screen.',
    anyShift,
  ),
  'presenter.video': show(
    'Play / pause video',
    ['K'],
    'Control video.',
    anyShift,
  ),
  'presenter.mute': show('Mute video', ['M'], 'Control video.', anyShift),
  'presenter.slower': show('Video slower', ['<'], 'Lower the speed.'),
  'presenter.faster': show('Video faster', ['>'], 'Raise the speed.'),
  'presenter.fullscreen': show(
    'Toggle fullscreen',
    ['F'],
    'Fill the screen.',
    anyShift,
  ),
  'presenter.notes': show(
    'Show notes',
    ['S'],
    'Toggle speaker notes.',
    anyShift,
  ),
  'presenter.timer': show('Show timer', ['T'], 'Toggle the timer.', anyShift),
  'presenter.pen': show('Toggle pen', ['Mod+P'], 'Draw on the slide.', typing),
  'presenter.erase': show(
    'Erase ink',
    ['E', 'C'],
    'Remove drawings.',
    anyShift,
  ),
  'presenter.laser': show(
    'Toggle laser pointer',
    ['Mod+L'],
    'Keep the laser on.',
    typing,
  ),
  'presenter.laserHold': show(
    'Laser pointer while held',
    ['L'],
    'Point while the key is down.',
    anyShift,
  ),
  'presenter.exit': show(
    'End presentation',
    ['Escape'],
    'Leave the show.',
    typing,
  ),
  'presenter.exitAlt': show(
    'End presentation (clicker)',
    ['-'],
    'Leave the show.',
  ),
  'presenterView.next': monitor(
    'Next step',
    next,
    'Advance the audience window.',
    step,
  ),
  'presenterView.previous': monitor(
    'Previous step',
    previous,
    'Move the audience window back.',
    step,
  ),
}

export type CommandId = keyof typeof definitions
export const COMMANDS: Record<CommandId, CommandDefinition> = definitions
export const COMMAND_IDS = Object.keys(COMMANDS) as CommandId[]

/** Requested shortcuts with nothing to act on in a source-based deck. */
export const NOT_APPLICABLE: { name: string; keys: string; reason: string }[] =
  [
    {
      name: 'Group and ungroup',
      keys: 'Ctrl/⌘+G, Ctrl/⌘+Shift+G',
      reason: 'Slides are source files without canvas objects.',
    },
    {
      name: 'Bring forward or backward, to front or back',
      keys: 'Ctrl/⌘+] and [',
      reason: 'There is no object stacking order.',
    },
    {
      name: 'Nudge objects',
      keys: 'Arrows, Shift+Arrows',
      reason: 'Layout is set in the slide source.',
    },
    {
      name: 'Grid, guides and rulers',
      keys: "Ctrl/⌘+' ; R",
      reason: 'There is no editing canvas.',
    },
    {
      name: 'Actual size',
      keys: 'Ctrl/⌘+1',
      reason: 'The preview zooms relative to the window only.',
    },
    {
      name: 'Toggle slide numbers',
      keys: '—',
      reason: 'There is no slide number setting.',
    },
  ]
