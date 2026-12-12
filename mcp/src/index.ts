import cors from '@fastify/cors';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createMcpFastifyApp, type CreateMcpFastifyAppOptions } from '@modelcontextprotocol/fastify';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { createGitHubMcpServer } from './github-mcp/github-mcp-server.js';
import { getGitHubAuthorizationUrl } from './github-mcp/modules/github-authenticate.js';
import { handleGitHubCallback } from './github-mcp/modules/github-callback.js';
import { disconnectGitHub } from './github-mcp/modules/github-disconnect.js';
import { getGitHubProfile } from './github-mcp/modules/github-profile.js';
import { githubOAuthConfig } from './github-mcp/common/github-oauth.js';
import { logger } from './common/logger.js';
import {
    createRequestSessionCookie,
    getOrCreateRequestSession,
    runWithRequestSession
} from './common/request-session.js';
import {
    disconnectGoogleDrive,
    getGoogleDriveAuthorizationUrl,
    handleGoogleDriveCallback,
    isGoogleDriveConnected
} from './google-drive/common/google-drive.js';

const allowedHosts = new Set(
    (process.env.MCP_ALLOWED_HOSTS ?? 'myapp.local,localhost,127.0.0.1')
        .split(',')
        .map((host) => host.trim())
        .filter(Boolean)
);
allowedHosts.add(new URL(githubOAuthConfig.homepageUrl).hostname);

const app = createMcpFastifyApp({ host: '0.0.0.0', allowedHosts: [...allowedHosts] } as CreateMcpFastifyAppOptions);
const mcpCorsMethods = ['GET', 'POST', 'DELETE', 'OPTIONS'];
const mcpCorsHeaders = ['Accept', 'Content-Type', 'Mcp-Protocol-Version', 'Mcp-Session-Id'];

await app.register(cors, {
    origin: githubOAuthConfig.homepageUrl,
    credentials: true,
    methods: mcpCorsMethods,
    allowedHeaders: mcpCorsHeaders,
    exposedHeaders: ['Mcp-Session-Id']
});

app.setErrorHandler((error, request, reply) => {
    const errorMessage = error instanceof Error ? error.message : 'Unknown server error.';
    const statusCode =
        typeof error === 'object' &&
        error !== null &&
        'statusCode' in error &&
        typeof error.statusCode === 'number'
            ? error.statusCode
            : 500;

    logger.error('MCP HTTP request failed', {
        method: request.method,
        url: request.url,
        error: errorMessage
    });

    if (reply.sent) return reply;

    return reply.code(statusCode).send({
        error: statusCode < 500 ? errorMessage : 'The MCP server could not complete the request.'
    });
});

function createRequestSession(request: FastifyRequest, reply: FastifyReply): string {
    const { sessionId, isNew } = getOrCreateRequestSession(request.headers.cookie);
    if (isNew) {
        const secureCookie = request.protocol === 'https'
            || process.env.NODE_ENV === 'production'
            || process.env.SESSION_COOKIE_SECURE === 'true';
        reply.raw.setHeader('Set-Cookie', createRequestSessionCookie(sessionId, secureCookie));
    }
    return sessionId;
}

function getExistingRequestSession(request: FastifyRequest): string | undefined {
    const { sessionId, isNew } = getOrCreateRequestSession(request.headers.cookie);
    return isNew ? undefined : sessionId;
}

app.post('/auth/github/start', async (request, reply) => {
    const sessionId = createRequestSession(request, reply);
    const authorizationUrl = await runWithRequestSession(sessionId, getGitHubAuthorizationUrl);
    return reply.send({ authorizationUrl });
});

app.post('/auth/github/callback', async (request, reply) => {
    const sessionId = getExistingRequestSession(request);
    if (!sessionId) {
        return reply.code(400).send({ error: 'The browser session expired. Start GitHub authorization again.' });
    }
    try {
        const message = await runWithRequestSession(sessionId, () => handleGitHubCallback(request.body));
        return reply.send({ message });
    } catch (error) {
        if (error instanceof Error && error.message === 'Invalid or expired GitHub OAuth callback.') {
            return reply.code(400).send({ error: error.message });
        }
        throw error;
    }
});

app.get('/auth/github/status', async (request, reply) => {
    const sessionId = getExistingRequestSession(request);
    if (!sessionId) return reply.send({ connected: false });
    const status = await runWithRequestSession(sessionId, async () => {
        try {
            const profile = await getGitHubProfile();
            return { connected: true, login: profile.login };
        } catch (error) {
            if (error instanceof Error && error.message.includes('GitHub is not connected')) {
                return { connected: false };
            }
            throw error;
        }
    });
    return reply.send(status);
});

app.post('/auth/github/disconnect', async (request, reply) => {
    const sessionId = getExistingRequestSession(request);
    if (!sessionId) return reply.send({ disconnected: false });
    const message = await runWithRequestSession(sessionId, disconnectGitHub);
    return reply.send({ disconnected: true, message });
});

app.post('/auth/google/start', async (request, reply) => {
    const sessionId = createRequestSession(request, reply);
    const authorizationUrl = await runWithRequestSession(sessionId, getGoogleDriveAuthorizationUrl);
    return reply.send({ authorizationUrl });
});

app.post('/auth/google/callback', async (request, reply) => {
    const sessionId = getExistingRequestSession(request);
    if (!sessionId) {
        return reply.code(400).send({ error: 'The browser session expired. Start Google authorization again.' });
    }
    try {
        const message = await runWithRequestSession(sessionId, () => handleGoogleDriveCallback(request.body));
        return reply.send({ message });
    } catch (error) {
        if (error instanceof Error && error.message === 'Invalid or expired Google OAuth callback.') {
            return reply.code(400).send({ error: error.message });
        }
        throw error;
    }
});

app.get('/auth/google/status', async (request, reply) => {
    const sessionId = getExistingRequestSession(request);
    if (!sessionId) return reply.send({ connected: false });
    const connected = await runWithRequestSession(sessionId, isGoogleDriveConnected);
    return reply.send({ connected });
});

app.post('/auth/google/disconnect', async (request, reply) => {
    const sessionId = getExistingRequestSession(request);
    if (!sessionId) return reply.send({ disconnected: false });
    return reply.send(await runWithRequestSession(sessionId, disconnectGoogleDrive));
});

type McpDefinition = {
    name: string;
    aliases?: string[];
    createServer: () => ReturnType<typeof createGitHubMcpServer>;
};

const mcpDefinitions: McpDefinition[] = [
    { name: 'mcp', aliases: ['github-mcp'], createServer: createGitHubMcpServer }
];

const handleMcpRequest = async (request: FastifyRequest, reply: FastifyReply) => {
        const { mcpName } = request.params as { mcpName: string };
        logger.info('MCP request started', { method: request.method, mcpName });
        const definition = mcpDefinitions.find(
            (candidate) => candidate.name === mcpName || candidate.aliases?.includes(mcpName)
        );
        if (!definition) {
            logger.warn('MCP request rejected: server not found', { mcpName });
            return reply.code(404).send({ error: `MCP server '${mcpName}' was not found.` });
        }

        const origin = request.headers.origin;
        if (origin === githubOAuthConfig.homepageUrl) {
            reply.raw.setHeader('Access-Control-Allow-Origin', origin);
            reply.raw.setHeader('Access-Control-Allow-Methods', mcpCorsMethods.join(', '));
            reply.raw.setHeader('Access-Control-Allow-Headers', mcpCorsHeaders.join(', '));
            reply.raw.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
            reply.raw.setHeader('Access-Control-Allow-Credentials', 'true');
            reply.raw.setHeader('Vary', 'Origin');
        }

        const sessionId = createRequestSession(request, reply);

        await runWithRequestSession(sessionId, async () => {
            // Each stateless HTTP request gets its own server so concurrent clients cannot share transport state.
            const server = await definition.createServer();
            const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
            await server.connect(transport);

            reply.raw.on('close', () => {
                void transport.close().catch((error: unknown) => {
                    logger.warn('MCP transport cleanup failed', { mcpName, error });
                });
            });

            await transport.handleRequest(request.raw, reply.raw, request.body);
        });
        logger.info('MCP request completed', { method: request.method, mcpName });
};

app.get('/:mcpName', handleMcpRequest);
app.post('/:mcpName', handleMcpRequest);
app.delete('/:mcpName', handleMcpRequest);

try {
    await app.listen({ host: '0.0.0.0', port: 3000 });
    logger.info('MCP server started', { port: 3000 });
    console.log('Server is running on http://localhost:3000');
    for (const definition of mcpDefinitions) {
        console.log(`${definition.name} is available at http://localhost:3000/${definition.name}`);
    }
} catch (error) {
    logger.error('MCP server failed to start', error);
    process.exitCode = 1;
}