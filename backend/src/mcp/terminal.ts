import { spawn } from 'node:child_process';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { ProjectError } from '../core/errors.js';
import { isDirectoryPath, resolveRealPath } from '../core/node-file-system.js';
import { normalizeProjectPath } from '../core/path-safety.js';

const MAX_OUTPUT_BYTES_PER_STREAM = 32 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;

interface TerminalResult {
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  outputTruncated: false;
}

function isInsideRoot(rootPath: string, targetPath: string): boolean {
  const relativePath = relative(rootPath, targetPath);
  return (
    relativePath === '' ||
    (relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`) &&
      !isAbsolute(relativePath))
  );
}

async function resolveWorkingDirectory(
  rootPath: string,
  cwd?: string,
): Promise<{
  absolutePath: string;
  relativePath: string;
}> {
  const realRoot = await resolveRealPath(rootPath);
  const relativePath =
    cwd === undefined || cwd === '.' ? '' : normalizeProjectPath(cwd);
  const requestedPath = resolve(realRoot, relativePath);

  if (!isInsideRoot(realRoot, requestedPath)) {
    throw new ProjectError(
      'INVALID_PATH',
      'Working directory must stay inside the project root.',
    );
  }

  let absolutePath: string;
  try {
    absolutePath = await resolveRealPath(requestedPath);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new ProjectError(
        'INVALID_PATH',
        'Working directory does not exist.',
      );
    }
    throw error;
  }

  if (!isInsideRoot(realRoot, absolutePath)) {
    throw new ProjectError(
      'INVALID_PATH',
      'Working directory must stay inside the project root.',
    );
  }

  if (!(await isDirectoryPath(absolutePath))) {
    throw new ProjectError(
      'INVALID_PATH',
      'Working directory must be a project directory.',
    );
  }

  return { absolutePath, relativePath: relativePath || '.' };
}

function terminateProcess(child: ReturnType<typeof spawn>): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    const killer = spawn(
      'taskkill.exe',
      ['/PID', String(child.pid), '/T', '/F'],
      {
        windowsHide: true,
        stdio: 'ignore',
      },
    );
    killer.once('error', () => child.kill());
    return;
  }

  if (child.pid !== undefined) {
    try {
      process.kill(-child.pid, 'SIGTERM');
      return;
    } catch {
      child.kill('SIGTERM');
      return;
    }
  }
  child.kill('SIGTERM');
}

export async function runTerminalCommand(
  rootPath: string,
  command: string,
  cwd: string | undefined,
  timeoutMs: number | undefined,
  bashPath: string | undefined,
): Promise<TerminalResult> {
  const workingDirectory = await resolveWorkingDirectory(rootPath, cwd);
  const executable =
    bashPath || (process.platform === 'win32' ? 'bash.exe' : 'bash');
  const effectiveTimeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(executable, ['--noprofile', '--norc', '-c', command], {
      cwd: workingDirectory.absolutePath,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let outputLimitExceeded = false;
    let timedOut = false;
    let settled = false;
    let killFallback: NodeJS.Timeout | undefined;

    const finish = (error?: ProjectError, result?: TerminalResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (killFallback) clearTimeout(killFallback);
      if (error) rejectPromise(error);
      else if (result) resolvePromise(result);
    };

    const stop = (): void => {
      terminateProcess(child);
      killFallback = setTimeout(() => {
        if (process.platform === 'win32') {
          child.kill();
        } else if (child.pid !== undefined) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        }
      }, 2_000);
      killFallback.unref();
    };

    const capture = (
      stream: NodeJS.ReadableStream | null,
      chunks: Buffer[],
      currentBytes: () => number,
      setBytes: (value: number) => void,
    ): void => {
      stream?.on('data', (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const receivedBytes = currentBytes();
        const remainingBytes = MAX_OUTPUT_BYTES_PER_STREAM - receivedBytes;
        if (remainingBytes > 0) {
          const retained = buffer.subarray(0, remainingBytes);
          chunks.push(retained);
          setBytes(receivedBytes + retained.byteLength);
        }
        if (buffer.byteLength > remainingBytes && !outputLimitExceeded) {
          outputLimitExceeded = true;
          stop();
        }
      });
    };

    capture(
      child.stdout,
      stdout,
      () => stdoutBytes,
      (value) => {
        stdoutBytes = value;
      },
    );
    capture(
      child.stderr,
      stderr,
      () => stderrBytes,
      (value) => {
        stderrBytes = value;
      },
    );

    const timeout = setTimeout(() => {
      timedOut = true;
      stop();
    }, effectiveTimeout);
    timeout.unref();

    child.once('error', (error) => {
      finish(
        new ProjectError(
          'TERMINAL_UNAVAILABLE',
          'Bash could not be started. Install Bash or set SLIDEFORGE_BASH_PATH.',
          { cause: error },
        ),
      );
    });

    child.once('close', (exitCode, signal) => {
      const resultOutput = {
        cwd: workingDirectory.relativePath,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      };

      if (timedOut) {
        finish(
          new ProjectError(
            'COMMAND_TIMEOUT',
            `Command exceeded the ${effectiveTimeout} ms timeout.`,
            {
              details: { ...resultOutput, timeoutMs: effectiveTimeout },
            },
          ),
        );
      } else if (outputLimitExceeded) {
        finish(
          new ProjectError(
            'OUTPUT_LIMIT',
            'Command output exceeded the 32 KB per-stream limit.',
            {
              details: { ...resultOutput, outputTruncated: true },
            },
          ),
        );
      } else if (exitCode !== 0) {
        finish(
          new ProjectError(
            'COMMAND_FAILED',
            `Bash exited with code ${exitCode ?? signal ?? 'unknown'}.`,
            {
              details: { ...resultOutput, exitCode, signal },
            },
          ),
        );
      } else {
        finish(undefined, {
          ...resultOutput,
          exitCode: 0,
          outputTruncated: false,
        });
      }
    });
  });
}
