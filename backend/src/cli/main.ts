#!/usr/bin/env node
import { resolve } from 'node:path';
import { projectTrustKey, trustProject } from '../core/project-trust.js';
import { createServer } from '../server/app.js';
import { savePos } from '../documents/pos.js';
import { inspectOrUnpackPos, isPosPath } from '../documents/session.js';

async function packageCommand(action?: string, source?: string, target?: string) {
  if (action === 'pack' && source && target && isPosPath(target)) {
    const saved = await savePos(resolve(source), resolve(target));
    for (const warning of saved.warnings) process.stderr.write(`Warning: ${warning}\n`);
    process.stdout.write(`${JSON.stringify(saved.manifest, null, 2)}\n`);
    return;
  }
  if (source && isPosPath(source) &&
    ((action === 'inspect' && !target) || (action === 'unpack' && target))) {
    const { manifest, warnings } = await inspectOrUnpackPos(source, target);
    for (const warning of warnings) process.stderr.write(`Warning: ${warning}\n`);
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }
  throw new Error('Usage: kernova-slides pos pack <projectDirectory> <new.pos> | unpack <file.pos> <newDirectory> | inspect <file.pos>');
}

async function main(args: string[]): Promise<void> {
  const [command, projectPath, ...rest] = args;
  if (command === 'trust' && projectPath && rest.length === 0) {
    await trustProject(await projectTrustKey(resolve(projectPath)));
    process.stdout.write(`Trusted for real builds: ${resolve(projectPath)}\n`);
    return;
  }
  if (command === 'pos') {
    if (rest.length > 2) throw new Error('Unexpected argument to kernova-slides pos.');
    await packageCommand(projectPath, rest[0], rest[1]);
    return;
  }
  if (!projectPath || rest.length > 0 || (command !== 'serve' && command !== 'mcp')) {
    throw new Error('Usage: kernova-slides serve|mcp|trust <projectPath>');
  }
  if (command === 'mcp') {
    if (isPosPath(projectPath)) {
      throw new Error('Unpack the .pos with "kernova-slides pos unpack" before starting MCP for the working directory.');
    }
    const { createKernovaMcp } = await import('../mcp/server.js');
    const context = await createKernovaMcp(projectPath);
    const shutdown = (): void => {
      void context.close().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'MCP shutdown failed.';
        process.stderr.write(`${message}\n`);
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return;
  }

  const port = Number(process.env.SLIDEFORGE_PORT ?? 4317);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('SLIDEFORGE_PORT must be an integer between 1 and 65535.');
  }
  const host = process.env.SLIDEFORGE_HOST ?? '127.0.0.1';
  // The API has no authentication, so it must never be reachable from another machine.
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('SLIDEFORGE_HOST must be 127.0.0.1, ::1 or localhost.');
  }
  const app = await createServer({ projectPath: resolve(projectPath) });
  const address = await app.listen({ host, port }).catch(async (error: unknown) => {
    await app.close();
    throw error;
  });
  process.stderr.write(`Kernova Slides backend listening at ${address}\n`);
  process.send?.({ type: 'paper-os-backend-ready' });

  const close = async (): Promise<void> => {
    await app.close();
  };
  const shutdown = (): void => {
    void close().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Backend shutdown failed.';
      process.stderr.write(`${message}\n`);
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Backend startup failed.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
