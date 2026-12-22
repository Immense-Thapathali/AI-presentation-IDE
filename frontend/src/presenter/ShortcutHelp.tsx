import { Dialog, Kbd } from '../ui';

const SHORTCUTS: Array<[string, string]> = [
  ['Next slide / step', '→, Space, Page Down'],
  ['Previous slide / step', '←, Page Up'],
  ['First slide', 'Home'],
  ['Last slide', 'End'],
  ['Jump to slide', 'Digits + Enter'],
  ['Toggle blackout', 'B'],
  ['Toggle speaker notes', 'N'],
  ['Toggle fullscreen', 'F'],
  ['Toggle timer mode', 'T'],
  ['Pen pointer', 'P'],
  ['Laser pointer (hold)', 'L'],
  ['Clear pointer strokes', 'C'],
  ['Show this help', '?'],
  ['Exit presenter', 'Esc'],
];

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} title="Presenter shortcuts" onClose={onClose}>
      <ul className="shortcut-list">
        {SHORTCUTS.map(([label, keys]) => (
          <li key={label}>
            <span>{label}</span>
            <Kbd>{keys}</Kbd>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
