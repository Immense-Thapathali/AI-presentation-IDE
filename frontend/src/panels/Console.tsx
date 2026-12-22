import { Activity, AlertTriangle, Check, Info, Square, TerminalSquare, XCircle } from 'lucide-react';
import { Badge, Button, EmptyState, Tabs } from '../ui';
import type { Diagnostic, Health, Job } from '../api/types';
import type { LogLine } from '../state/workspace';

const severityIcon: Record<Diagnostic['severity'], typeof AlertTriangle> = {
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

export function Console({
  tab,
  onTabChange,
  logLines,
  diagnostics,
  jobs,
  health,
  onJumpToDiagnostic,
  onCancelJob,
}: {
  tab: string;
  onTabChange: (tab: string) => void;
  logLines: LogLine[];
  diagnostics: Diagnostic[];
  jobs: Job[];
  health: Health | null;
  onJumpToDiagnostic: (diagnostic: Diagnostic) => void;
  onCancelJob: (id: string) => void;
}) {
  return (
    <div className="console">
      <Tabs
        label="Workspace console"
        value={tab}
        onChange={onTabChange}
        tabs={[
          { value: 'build', label: 'Build log' },
          { value: 'problems', label: `Problems${diagnostics.length ? ` (${diagnostics.length})` : ''}` },
          { value: 'jobs', label: `Jobs${jobs.length ? ` (${jobs.length})` : ''}` },
          { value: 'toolchain', label: 'Toolchain' },
        ]}
      />
      <div className="console-content" role="tabpanel">
        {tab === 'build' && (
          logLines.length ? (
            <ul className="build-log" aria-label="Build log">
              {logLines.map((entry, index) => (
                <li key={index} className={`log-line log-${entry.stream}`}>{entry.line}</li>
              ))}
            </ul>
          ) : <EmptyState title="No build output yet" description="Build a slide to see streamed log output here." />
        )}
        {tab === 'problems' && (
          diagnostics.length ? (
            <ul className="problem-list" aria-label="Problems">
              {diagnostics.map((diagnostic) => {
                const Icon = severityIcon[diagnostic.severity];
                return (
                  <li key={diagnostic.id}>
                    <button type="button" className="problem-row" onClick={() => onJumpToDiagnostic(diagnostic)}>
                      <Icon size={14} aria-hidden="true" />
                      <span className="problem-message">{diagnostic.message}</span>
                      {diagnostic.file && (
                        <span className="problem-location">
                          {diagnostic.file}{diagnostic.line ? `:${diagnostic.line}` : ''}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <><Check size={15} /><span>No problems reported.</span></>
        )}
        {tab === 'jobs' && (
          jobs.length ? (
            <ul className="job-list" aria-label="Jobs">
              {jobs.map((job) => (
                <li key={job.id} className="job-row">
                  <span><Activity size={14} aria-hidden="true" /> {job.kind}{job.slideId ? ` · ${job.slideId}` : ''}</span>
                  <Badge tone={job.status === 'failed' ? 'danger' : job.status === 'succeeded' ? 'success' : 'neutral'}>{job.status}</Badge>
                  <progress value={job.progress} max={1} aria-label={`${job.kind} progress`} />
                  {(job.status === 'queued' || job.status === 'running') && (
                    <Button variant="ghost" onClick={() => onCancelJob(job.id)}><Square size={12} /> Cancel</Button>
                  )}
                </li>
              ))}
            </ul>
          ) : <><Activity size={15} /><span>No active jobs.</span></>
        )}
        {tab === 'toolchain' && (
          health ? (
            <ul className="toolchain-list" aria-label="Toolchain status">
              <li><TerminalSquare size={15} /> Builder mode: <Badge tone={health.builderMode === 'mock' ? 'warning' : 'success'}>{health.builderMode}</Badge> — {health.builderModeReason}</li>
              {Object.entries(health.tools).map(([name, tool]) => (
                <li key={name}>
                  <Badge tone={tool.found ? 'success' : 'neutral'}>{tool.found ? 'Found' : 'Missing'}</Badge> {name}{tool.version ? ` · ${tool.version}` : ''}
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Toolchain status unavailable" description="Toolchain details could not be loaded from the backend." />
        )}
      </div>
    </div>
  );
}
