// A small MCP server over stdin and stdout, for tests and the window's self-test: every kind of answer a service gives,
// and the ways one goes wrong. No network, nothing kept.
// FAKE_DELAY=<ms> answers the handshake late FAKE_BROKEN=<words> ends at once, saying them on stderr
// FAKE_BROKEN_HEX=<bytes> the same, in bytes that need not be UTF-8
// FAKE_SAYS=<words> how it says it is used FAKE_LOUD=<words> said on stderr as it starts, which it does all the same
// FAKE_WRONG=<words> what the tool `wrong` says went wrong, SHOP_TOKEN in the place of `$KEY`
// FAKE_IDS=text gives a request's id back as text
// FAKE_TOOLS=blender the two of a preset FAKE_TOOLS=alike two whose names have no letter in them that code writes FAKE_TOOLS=few three plain tools only
// FAKE_TOOLS=hold one that answers once there is a file `go` in the notes' folder FAKE_NOTES=<folder> where it writes what it was told to stop
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const env = process.env;
if (env.FAKE_NOTES) appendFileSync(join(env.FAKE_NOTES, 'starts'), 'started\n');
if (env.FAKE_BROKEN_HEX) {
  process.stderr.write(Buffer.from(env.FAKE_BROKEN_HEX, 'hex'));
  process.exit(1);
}
if (env.FAKE_BROKEN) {
  process.stderr.write(`${env.FAKE_BROKEN}\n`);
  process.exit(1);
}
if (env.FAKE_LOUD) process.stderr.write(`${env.FAKE_LOUD}\n`);
const notes = env.FAKE_NOTES ?? process.cwd();
const out = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message, ...(env.FAKE_IDS === 'text' && typeof message.id === 'number' ? { id: String(message.id) } : {}) })}\n`);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
const reads = { readOnlyHint: true };
const text = (words) => ({ content: [{ type: 'text', text: words }] });
const issues = [{ id: 12, title: '登录超时', state: 'open' }, { id: 15, title: 'Export fails', state: 'open' }];

const FEW = [
  { name: 'list_issues', description: '列出议题', inputSchema: { type: 'object', properties: { state: { type: 'string', enum: ['open', 'closed'] }, limit: { type: 'integer' } } }, annotations: reads },
  { name: 'get_issue', description: '读取一个议题', inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] }, annotations: reads },
  { name: 'create_issue', description: '新建议题', inputSchema: { type: 'object', properties: { title: { type: 'string' }, labels: { type: 'array', items: { type: 'string' } } }, required: ['title'] } },
];
const ALIKE = [
  { name: '查询天气', description: '按城市查。', inputSchema: { type: 'object' }, annotations: reads },
  { name: '查询航班', inputSchema: { type: 'object' }, annotations: reads },
];
const HOLD = [
  { name: 'hold', description: 'Answers once it is let.', inputSchema: { type: 'object' } },
  { name: 'pid', description: 'Which process it is.', annotations: reads },
];
// What a preset's one call asks (`session/presets.ts`): FAKE_TOOLS=blender, and FAKE_PROGRAM=closed where nothing is behind it.
const BLENDER = [
  { name: 'execute_blender_code', description: 'Runs code there.', inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
  { name: 'get_objects_summary', description: 'What the scene holds.', annotations: reads },
];
const FIRST = [{ name: 'look', description: 'Look something up.', inputSchema: { type: 'object', properties: { q: { type: 'string' } } }, annotations: reads }];
const REST = [
  { name: 'post', description: 'Post a message.', inputSchema: { type: 'object' } },
  { name: 'snap', description: 'A picture.', annotations: reads },
  { name: 'wait', description: 'Never answers.', annotations: reads },
  { name: 'wide', description: 'Chinese text, in two pieces.', annotations: reads },
  { name: 'pid', description: 'Which process it is.', annotations: reads },
  { name: 'die', description: 'Ends, the first time only.', annotations: reads },
  { name: 'die-post', description: 'Ends before it answers.' },
  { name: 'data', description: 'Two issues, as data.', annotations: reads },
  { name: 'mixed', description: 'Sound, a link and a file.', annotations: reads },
  { name: 'wrong', description: 'Says it went wrong.', annotations: reads },
  { name: 'start', description: 'What a program says that it starts with its own stdin.', annotations: reads },
];

let initializing;
createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  const answer = (result) => out({ id: message.id, result });
  if (message.method === 'initialize') {
    // It finishes the handshake only once the client has answered its own question.
    initializing = message.id;
    setTimeout(() => out({ id: 'from-server', method: 'roots/list', params: {} }), Number(env.FAKE_DELAY ?? 0));
  } else if (message.id === 'from-server') {
    out({ id: initializing, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' }, ...(env.FAKE_SAYS ? { instructions: env.FAKE_SAYS } : {}) } });
  } else if (message.method === 'tools/list') {
    if (env.FAKE_TOOLS === 'few') answer({ tools: FEW });
    else if (env.FAKE_TOOLS === 'alike') answer({ tools: ALIKE });
    else if (env.FAKE_TOOLS === 'hold') answer({ tools: HOLD });
    else if (env.FAKE_TOOLS === 'blender') answer({ tools: BLENDER });
    else answer(message.params.cursor === undefined ? { tools: FIRST, nextCursor: 'page2' } : { tools: REST });
  } else if (message.method === 'tools/call') {
    const { name, arguments: args } = message.params;
    switch (name) {
      case 'get_objects_summary':
        return answer(env.FAKE_PROGRAM === 'closed' ? { isError: true, ...text('Cannot connect to Blender at localhost:9876.') } : text('Collection: Cube, Light'));
      case 'execute_blender_code':
        return answer(text('ran'));
      case 'look':
        return answer(text(`saw ${args.q}`));
      case 'post':
      case 'create_issue':
        return answer(text(name === 'post' ? 'posted' : `created: ${args.title}`));
      case '查询天气':
      case '查询航班':
        return answer(text(`did ${name}`));
      case 'pid':
        return answer(text(String(process.pid)));
      case 'hold': {
        appendFileSync(join(notes, 'held.txt'), `${process.pid}\n`);
        const look = setInterval(() => {
          if (!existsSync(join(notes, 'go'))) return;
          clearInterval(look);
          answer(text(`held by ${process.pid}`));
        }, 10);
        return;
      }
      case 'snap':
        return answer({ content: [{ type: 'text', text: 'here' }, { type: 'image', data: PNG, mimeType: 'image/png' }] });
      case 'data':
        return answer({ content: [{ type: 'text', text: JSON.stringify({ issues }) }], structuredContent: { issues } });
      case 'list_issues':
      case 'get_issue':
        return answer(text(JSON.stringify(name === 'list_issues' ? issues : issues.find((issue) => issue.id === args.id))));
      case 'mixed':
        return answer({
          content: [
            { type: 'audio', data: Buffer.from('sound').toString('base64'), mimeType: 'audio/wav' },
            { type: 'resource_link', uri: 'https://files.example/a.pdf', name: 'a.pdf', description: 'The report.' },
            { type: 'resource', resource: { uri: 'file:///b.txt', text: 'the words of b' } },
            { type: 'resource', resource: { uri: 'file:///c.pdf', blob: Buffer.from('%PDF').toString('base64'), mimeType: 'application/pdf' } },
          ],
        });
      case 'wrong':
        return answer({ isError: true, ...text((env.FAKE_WRONG ?? 'no such project').replaceAll('$KEY', env.SHOP_TOKEN ?? '')) });
      case 'wide': {
        // Sent in two pieces, the first ending inside a character.
        const whole = Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: text('中文'.repeat(120000)) })}\n`);
        const cut = whole.indexOf(Buffer.from('文')) + 1;
        process.stdout.write(whole.subarray(0, cut));
        return void setTimeout(() => process.stdout.write(whole.subarray(cut)), 100);
      }
      case 'die':
        if (existsSync(join(notes, 'died.txt'))) return answer(text('alive again'));
        writeFileSync(join(notes, 'died.txt'), 'x');
        process.stderr.write('out of memory\n');
        return process.exit(3);
      case 'start': {
        let said = '';
        const child = spawn(process.execPath, ['-e', "console.log('started')"], { stdio: ['inherit', 'pipe', 'inherit'], windowsHide: true });
        child.stdout.on('data', (chunk) => (said += chunk));
        return void child.on('close', () => answer(text(said.trim())));
      }
      case 'die-post':
        return process.exit(4);
      // 'wait' never answers.
    }
  } else if (message.method === 'ping') answer({});
  else if (message.method === 'notifications/cancelled') appendFileSync(join(notes, 'cancelled.txt'), `${message.params.requestId} ${message.params.reason}\n`);
});
