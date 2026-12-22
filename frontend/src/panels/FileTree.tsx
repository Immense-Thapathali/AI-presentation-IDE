import type { FileNode } from '../api/types';
import { ChevronRight, File as FileIcon, Folder } from 'lucide-react';
import { useState } from 'react';

function TreeNode({ node, depth, activePath, onOpen }: {
  node: FileNode;
  depth: number;
  activePath: string | null;
  onOpen: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  if (node.type === 'file') {
    return (
      <button
        type="button"
        className={`file-tree-row ${activePath === node.path ? 'selected' : ''}`}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
        onClick={() => onOpen(node.path)}
      >
        <FileIcon size={13} aria-hidden="true" /> <span>{node.name}</span>
      </button>
    );
  }
  return (
    <div role="group">
      <button
        type="button"
        className="file-tree-row file-tree-directory"
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        <ChevronRight size={13} aria-hidden="true" className={expanded ? 'rotated' : ''} />
        <Folder size={13} aria-hidden="true" /> <span>{node.name}</span>
      </button>
      {expanded && (node.children ?? []).map((child) => (
        <TreeNode key={child.path} node={child} depth={depth + 1} activePath={activePath} onOpen={onOpen} />
      ))}
    </div>
  );
}

export function FileTree({ root, activePath, onOpen }: {
  root: FileNode | null;
  activePath: string | null;
  onOpen: (path: string) => void;
}) {
  if (!root) return <p className="file-tree-empty">Loading project files…</p>;
  return (
    <div className="file-tree" role="tree" aria-label="Project files">
      {(root.children ?? []).map((child) => (
        <TreeNode key={child.path} node={child} depth={0} activePath={activePath} onOpen={onOpen} />
      ))}
    </div>
  );
}
