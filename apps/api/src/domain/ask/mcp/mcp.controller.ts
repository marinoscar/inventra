import { All, Controller, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { CATALOG_PERMISSIONS } from '../../catalog/catalog.permissions';
import { McpService } from './mcp.service';

const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', error: { code, message }, id: null });

/**
 * MCP over Streamable HTTP, stateless: POST only. Who may call, the token's
 * audience, its scopes and a disconnected client are the platform guard's work.
 */
@ApiExcludeController()
@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @All()
  @Auth({ permissions: [CATALOG_PERMISSIONS.INVENTORY_READ.id] })
  async handle(@CurrentPrincipal() principal: Principal, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    // A browser page of another site must not reach this (DNS rebinding). Assistants' servers send no Origin.
    const { origin } = req.headers;
    const appUrl = this.mcp.appUrl();
    if (origin && (!appUrl || origin !== new URL(appUrl).origin)) return reply.status(403).send(rpcError(-32000, 'Origin not allowed'));
    // No sessions and no server stream: nothing to GET or DELETE.
    if (req.method !== 'POST') return reply.status(405).header('allow', 'POST').send(rpcError(-32000, 'Method not allowed'));
    // One message a request: a batch would pass the checks below and the limit as one call.
    if (Array.isArray(req.body)) return reply.status(400).send(rpcError(-32600, 'Batch requests are not supported'));
    if ((req.body as { method?: unknown } | undefined)?.method === 'subscriptions/listen') {
      return reply.status(404).send(rpcError(-32601, 'Method not found'));
    }
    const wait = this.mcp.limited(principal.userId);
    if (wait !== undefined) return reply.status(429).header('retry-after', String(wait)).send(rpcError(-32000, 'Too many requests'));

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      // The credential stays here: the SDK has no use for it.
      if (value === undefined || name === 'authorization' || name === 'cookie') continue;
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    const request = new Request(new URL('/api/mcp', appUrl || 'http://localhost'), { method: 'POST', headers });
    const response = await this.mcp.handle(principal, request, req.body);
    response.headers.forEach((value, name) => void reply.header(name, value));
    return reply.status(response.status).send(await response.text());
  }
}
