import { FakeAiProvider } from './fake.js';
import { OpenAiProvider } from './openai.js';
import type { AiProvider } from './provider.js';

export function aiProviderFromEnv(env: NodeJS.ProcessEnv = process.env): AiProvider {
  if (env.SLIDEFORGE_AI_PROVIDER === 'fake') return new FakeAiProvider();
  return new OpenAiProvider({ apiKey: env.OPENAI_API_KEY, model: env.SLIDEFORGE_OPENAI_MODEL });
}
