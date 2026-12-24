/**
 * What really leaves for the service on this protocol: its SDK passes on only the fields it knows and drops the rest
 * without a word, so what is handed to the SDK proves nothing.
 */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GoogleGenAIChatProvider } from '#/providers/google-genai';

let server: Server;
let baseUrl = '';
let sent: Record<string, unknown> = {};
beforeAll(async () => {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (piece: Buffer) => (body += piece.toString()));
    request.on('end', () => {
      sent = JSON.parse(body) as Record<string, unknown>;
      response.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: {"candidates":[{"content":{"role":"model","parts":[{"text":"ok"}]},"finishReason":"STOP"}]}\n\n');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => void server.close());

describe('the request as the service receives it', () => {
  it('the system words, the tools, the limits, how hard to think, a call with its signature, and its result', async () => {
    const provider = new GoogleGenAIChatProvider({ model: 'gemini-3-pro', apiKey: 'k', baseUrl }).withThinking('high').withGenerationKwargs({ max_output_tokens: 900, temperature: 0.2, top_k: 3, top_p: 0.5 });
    const parameters = { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] };
    const stream = await provider.generate('Be brief.', [{ name: 'read', description: 'Reads a file.', parameters }], [
      { role: 'user', content: [{ type: 'text', text: 'Look at a.txt' }], toolCalls: [] },
      { role: 'assistant', content: [{ type: 'think', think: '', encrypted: 'c2ln' }], toolCalls: [{ type: 'function', id: 'read_1', name: 'read', arguments: '{"path":"a.txt"}' }] },
      { role: 'tool', content: [{ type: 'text', text: 'hello' }], toolCalls: [], toolCallId: 'read_1' },
    ]);
    for await (const _part of stream) void _part;

    expect(sent['systemInstruction']).toMatchObject({ parts: [{ text: 'Be brief.' }] });
    expect(sent['tools']).toEqual([{ functionDeclarations: [{ name: 'read', description: 'Reads a file.', parametersJsonSchema: parameters }] }]);
    expect(sent['generationConfig']).toEqual({ maxOutputTokens: 900, temperature: 0.2, topK: 3, topP: 0.5, thinkingConfig: { includeThoughts: true, thinkingLevel: 'HIGH' } });
    const [, call, result] = sent['contents'] as { parts: Record<string, unknown>[] }[];
    expect(call?.parts).toEqual([{ functionCall: { name: 'read', args: { path: 'a.txt' } }, thoughtSignature: 'c2ln' }]);
    expect(result?.parts[0]).toMatchObject({ functionResponse: { name: 'read', response: { output: 'hello' } } });
  });
});
