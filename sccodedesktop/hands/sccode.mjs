// `sccode`: the command a command or a script runs to reach the hands that live in sccode.
// sccode list [<name>|<start>] [--json] what there is, a line each; with the whole name of one, how it is called
// sccode call <name> [args-json|-] [--json] use one ("-": the arguments come on stdin)
// It talks to the session that started this process, over the channel named in SCCODE_SOCKET, with SCCODE_TOKEN and
// the call it runs inside (SCCODE_CALL). Progress goes to stderr; the result's text to stdout, or all of it as JSON
// with --json. Exit code: 0 done, 1 not done, 2 could not ask.
// Plain JavaScript, no dependencies: it runs under whatever Node runs sccode.

import { connect } from 'node:net';
import { StringDecoder } from 'node:string_decoder';

// From PowerShell its arguments come in the environment, as they were written (`shell.ts`).
const argv = process.env.SCCODE_ARGV?.split('\x1f') ?? process.argv.slice(2);
const json = argv.includes('--json');
const [command, name, given] = argv.filter((arg) => arg !== '--json');

function fail(message) {
  process.stderr.write(`sccode: ${message}\n`);
  process.exit(2);
}

const usage = 'usage: sccode list [name] [--json] | sccode call <name> [args-json|-] [--json]';
const socket = process.env.SCCODE_SOCKET;
const token = process.env.SCCODE_TOKEN;
const parent = process.env.SCCODE_CALL ?? '';
if (command !== 'list' && command !== 'call') fail(usage);
if (command === 'call' && (name === undefined || name === '')) fail(usage);
if (socket === undefined || token === undefined) fail('this is not running inside an sccode session');

async function argumentsGiven() {
  if (given === undefined) return {};
  let text = given;
  if (given === '-') {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    text = Buffer.concat(chunks).toString('utf8');
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    return fail(`the arguments are not valid JSON: ${error.message}`);
  }
}

const request = command === 'list' ? { token, parent, list: true, ...(name === undefined ? {} : { which: name }) } : { token, parent, name, args: await argumentsGiven() };
const channel = connect(socket);
let held = '';
let answered = false;
// One decoder for the channel: a character split across two chunks is joined, not garbled.
const decoder = new StringDecoder('utf8');

channel.on('error', (error) => fail(`could not reach the session: ${error.message}`));
channel.on('connect', () => channel.write(`${JSON.stringify(request)}\n`));
channel.on('data', (chunk) => {
  held += decoder.write(chunk);
  for (let end = held.indexOf('\n'); end !== -1; end = held.indexOf('\n')) {
    const line = held.slice(0, end);
    held = held.slice(end + 1);
    if (line === '') continue;
    const message = JSON.parse(line);
    if (message.live !== undefined) process.stderr.write(message.live);
    else if (message.refused !== undefined) {
      answered = true;
      fail(message.refused);
    } else if (message.list !== undefined) {
      answered = true;
      if (json) process.stdout.write(`${JSON.stringify(message.list, null, 2)}\n`);
      else process.stdout.write(`${message.text}\n`);
      channel.end();
      process.exitCode = 0;
    } else if (message.result !== undefined) {
      answered = true;
      const result = message.result;
      if (json) process.stdout.write(`${JSON.stringify(result)}\n`);
      else {
        // What is not text (a picture) is a file: named, so that read shows it.
        const text = result.text ?? (result.parts ?? []).map((part) => (part.type === 'text' ? part.text : `[${part.type}: ${part.path}]`)).join('\n');
        process.stdout.write(text.endsWith('\n') || text === '' ? text : `${text}\n`);
      }
      channel.end();
      process.exitCode = result.ok ? 0 : 1;
    }
  }
});
channel.on('close', () => {
  if (!answered) fail('the session closed the channel without an answer');
});
