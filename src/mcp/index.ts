#!/usr/bin/env node
/**
 * VisionBridge MCP stdio server.
 *
 * IMPORTANT: logs go to stderr only — stdout is the MCP transport.
 * Events are reported to the running dashboard via authenticated loopback IPC;
 * when the dashboard is absent, tool execution still completes.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { registerTools } from './tools.js';

async function main(): Promise<void> {
  const server = new McpServer({
    name: 'visionbridge',
    version: '0.1.0',
  });

  registerTools(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('visionbridge-mcp: stdio transport ready\n');
}

main().catch(err => {
  process.stderr.write(`visionbridge-mcp fatal: ${(err as Error).stack ?? err}\n`);
  process.exit(1);
});
