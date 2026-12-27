import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { CheckpointService } from '../core/checkpoints.js';
import { ProjectError } from '../core/errors.js';
import { deckEngine } from '../core/model.js';
import type { ProjectStore } from '../core/project-store.js';
import type { ProjectService } from '../core/project-service.js';
import type { BuildService } from '../core/build-service.js';
import { validateSlideId } from '../core/path-safety.js';
import { getEngine } from '../engines/index.js';
import { HttpError, recordBody, requestError } from '../server/http-error.js';
import { AiError, type AiProvider } from './provider.js';
import { contextFor, extractProposal, inputFor, instructionsFor, MAX_CONTEXT_CHARS, sha256 } from './prompt.js';

const MAX_PROMPT_CHARS = 4_000;
const MAX_REMEMBERED = 20;

export interface AiProjectContext {
  store: ProjectStore;
  project: ProjectService;
  builds: BuildService;
}

export interface AiRouteOptions<T extends AiProjectContext> {
  provider: AiProvider;
  requireProject(): T;
  /** The hash-guarded write used by PUT /api/files. */
  writeFile(opened: T, path: string, content: string, expectedHash: string): Promise<{ expectedHash: string }>;
  fileChanged(opened: T, path: string): Promise<void>;
  /** Aborts open streams on server shutdown. */
  streams: Set<() => void>;
}

interface Proposal {
  owner: AiProjectContext;
  slideId: string;
  path: string;
  sourceHash: string;
  proposed: string;
}

interface Applied {
  owner: AiProjectContext;
  path: string;
  appliedHash: string;
}

function remember<V>(map: Map<string, V>, key: string, value: V): void {
  map.set(key, value);
  if (map.size > MAX_REMEMBERED) map.delete(map.keys().next().value as string);
}

export function registerAiRoutes<T extends AiProjectContext>(app: FastifyInstance, options: AiRouteOptions<T>): void {
  const { provider } = options;
  const proposals = new Map<string, Proposal>();
  const applied = new Map<string, Applied>();

  async function loadContext(opened: T, slideId: string) {
    const slide = await opened.project.readSlide(validateSlideId(slideId));
    if (slide.type !== 'text') {
      throw new HttpError({ statusCode: 422, code: 'AI_UNSUPPORTED_SLIDE', message: 'AI editing is available for text slides only.' });
    }
    const engine = getEngine(deckEngine(await opened.project.readManifest()));
    const path = `slides/${slide.id}/${slide.source}`;
    const templatePath = Object.keys(engine.templateFiles)[0] as string;
    const source = await opened.store.readText(path);
    const template = (await opened.store.exists(templatePath)) ? await opened.store.readText(templatePath) : null;
    const instructions = instructionsFor(engine);
    const content = contextFor({
      engine, path, source, templatePath, template,
      diagnostics: opened.builds.diagnosticsFor(slide.id),
    });
    if (content.length > MAX_CONTEXT_CHARS) {
      throw new HttpError({ statusCode: 413, code: 'AI_CONTEXT_TOO_LARGE', message: 'The slide and template are too large to send to the AI provider.' });
    }
    return {
      slideId: slide.id,
      path,
      source,
      provider: provider.id,
      model: provider.model,
      instructions,
      content,
      contextHash: sha256(JSON.stringify([provider.id, provider.model, instructions, content])),
    };
  }

  function takeProposal(id: string, opened: T): Proposal {
    const proposal = proposals.get(id);
    if (!proposal || proposal.owner !== opened) {
      throw new HttpError({ statusCode: 404, code: 'AI_PROPOSAL_NOT_FOUND', message: 'This proposal is no longer available. Generate it again.' });
    }
    proposals.delete(id);
    return proposal;
  }

  async function currentHash(opened: T, path: string): Promise<string | null> {
    return (await opened.store.exists(path)) ? sha256(await opened.store.readText(path)) : null;
  }

  const conflict = (path: string) =>
    new ProjectError('CONFLICT', 'The slide source changed since this edit was generated.', { details: { path } });

  app.get('/api/ai/status', async () => ({ configured: provider.configured }));

  app.post('/api/ai/context', async (request) => {
    const body = recordBody(request.body, ['slideId'], ['slideId']);
    if (typeof body.slideId !== 'string') requestError('slideId must be a string.');
    const { source, ...context } = await loadContext(options.requireProject(), body.slideId);
    return { ...context, sourceHash: sha256(source) };
  });

  app.post('/api/ai/proposals', async (request, reply) => {
    const body = recordBody(request.body, ['slideId', 'prompt', 'contextHash', 'consent'], ['slideId', 'prompt', 'contextHash', 'consent']);
    const { slideId, prompt, contextHash, consent } = body;
    if (typeof slideId !== 'string' || typeof contextHash !== 'string') requestError('slideId and contextHash must be strings.');
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
      requestError(`The prompt must be 1 to ${MAX_PROMPT_CHARS} characters.`);
    }
    if (consent !== true) requestError('Consent to send content to the AI provider is required.');
    if (!provider.configured) {
      throw new HttpError({ statusCode: 503, code: 'AI_NOT_CONFIGURED', message: 'No AI provider is configured. Set OPENAI_API_KEY for the backend and restart it.' });
    }
    const opened = options.requireProject();
    const context = await loadContext(opened, slideId);
    if (context.contextHash !== contextHash) {
      throw new HttpError({ statusCode: 409, code: 'AI_CONTEXT_CHANGED', message: 'The content to be sent changed. Review it and send again.' });
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    options.streams.add(abort);
    reply.hijack();
    const response = reply.raw;
    response.on('close', abort);
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    const send = (event: 'delta' | 'proposal' | 'error', data: unknown) => {
      if (!response.writableEnded && !response.destroyed) {
        response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };
    try {
      let output = '';
      const chunks = provider.stream(
        { instructions: context.instructions, input: inputFor(context.content, prompt) },
        controller.signal,
      );
      for await (const text of chunks) {
        controller.signal.throwIfAborted();
        output += text;
        if (output.length > MAX_CONTEXT_CHARS * 2) {
          throw new AiError('AI_INVALID_OUTPUT', 'The model response was too large.');
        }
        send('delta', { text });
      }
      controller.signal.throwIfAborted();
      const proposed = extractProposal(output, context.source);
      const proposalId = randomUUID();
      const sourceHash = sha256(context.source);
      remember(proposals, proposalId, { owner: opened, slideId: context.slideId, path: context.path, sourceHash, proposed });
      send('proposal', { proposalId, slideId: context.slideId, path: context.path, sourceHash, original: context.source, proposed });
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof AiError) {
          send('error', { code: error.code, message: error.message });
        } else {
          // Deliberately not logging the error: provider internals may quote credentials.
          request.log.error('AI generation failed unexpectedly.');
          send('error', { code: 'AI_PROVIDER_ERROR', message: 'The AI request failed.' });
        }
      }
    } finally {
      options.streams.delete(abort);
      response.end();
    }
  });

  app.delete<{ Params: { id: string } }>('/api/ai/proposals/:id', async (request, reply) => {
    takeProposal(request.params.id, options.requireProject());
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>('/api/ai/proposals/:id/accept', async (request) => {
    const opened = options.requireProject();
    const proposal = takeProposal(request.params.id, opened);
    if ((await currentHash(opened, proposal.path)) !== proposal.sourceHash) throw conflict(proposal.path);
    const checkpoint = await new CheckpointService(opened.store).create(`ai_edit:${proposal.slideId}`, [proposal.path]);
    const { expectedHash } = await options.writeFile(opened, proposal.path, proposal.proposed, proposal.sourceHash);
    remember(applied, checkpoint.id, { owner: opened, path: proposal.path, appliedHash: expectedHash });
    return { path: proposal.path, expectedHash, checkpointId: checkpoint.id };
  });

  app.post<{ Params: { id: string } }>('/api/ai/checkpoints/:id/restore', async (request) => {
    const opened = options.requireProject();
    const change = applied.get(request.params.id);
    if (!change || change.owner !== opened) {
      throw new ProjectError('CHECKPOINT_NOT_FOUND', 'This AI edit can no longer be undone here.');
    }
    if ((await currentHash(opened, change.path)) !== change.appliedHash) throw conflict(change.path);
    const result = await new CheckpointService(opened.store).restore(request.params.id);
    applied.delete(request.params.id);
    await options.fileChanged(opened, change.path);
    return {
      path: change.path,
      expectedHash: await currentHash(opened, change.path),
      safetyCheckpointId: result.safetyCheckpoint,
    };
  });
}
