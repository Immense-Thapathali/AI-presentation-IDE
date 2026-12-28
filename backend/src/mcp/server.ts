import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { resolve } from 'node:path';
import { createMcpContext } from './handlers.js';

export async function createKernovaMcp(projectPath: string): Promise<{
  server: McpServer;
  close(): Promise<void>;
}> {
  const server = new McpServer({
    name: 'kernova-slides',
    version: '1.0.5',
    title: 'Kernova Slides',
    description: 'Kernova Slides project tools for source-based STEM presentations.',
  });
  const context = await createMcpContext(resolve(projectPath), server, {
    terminal: {
      enabled: process.env.SLIDEFORGE_ENABLE_TERMINAL === '1',
      ...(process.env.SLIDEFORGE_BASH_PATH
        ? { bashPath: process.env.SLIDEFORGE_BASH_PATH }
        : {}),
    },
  });
  await server.connect(new StdioServerTransport());
  return {
    server,
    close: context.close,
  };
}
