import { describe, expect, it } from 'vitest';

import { joinLine, pastedServices, splitLine } from './pasted.ts';

describe('services pasted as text', () => {
  const tracker = { command: 'npx', args: ['-y', 'tracker-mcp'], env: { TOKEN: 'k' } };
  const inner = JSON.stringify(tracker);

  it('whole files of any agent, the piece a page shows, one entry alone, an address', () => {
    const all = { services: { tracker }, problems: {} };
    expect(pastedServices(`{"mcpServers":{"tracker":${inner}}}`)).toEqual(all);
    expect(pastedServices(`{"servers":{"tracker":${inner}}}`)).toEqual(all);
    expect(pastedServices(`{"mcp":{"servers":{"tracker":${inner}}}}`)).toEqual(all);
    expect(pastedServices(`{"tracker":${inner}}`)).toEqual(all);
    expect(pastedServices(`"tracker": ${inner},`)).toEqual(all);
    expect(pastedServices(`"mcpServers": {"tracker": ${inner}}`)).toEqual(all);
    // Without a name, one is made of what it runs or where it is.
    expect(pastedServices(inner)).toEqual(all);
    expect(pastedServices('{"command":"docker","args":["run","-i","--rm","ghcr.io/acme/tracker-mcp-server:latest"]}')).toMatchObject({ services: { tracker: { command: 'docker' } } });
    expect(pastedServices('{"command":"uvx","args":["mcp-server-time"]}')).toMatchObject({ services: { time: { command: 'uvx' } } });
    expect(pastedServices('{"command":"npx","args":["-y","@acme/server-files","/Users/me/桌面"]}')).toMatchObject({ services: { files: {} } });
    expect(pastedServices(' https://mcp.docs.example.com/v1/mcp ')).toEqual({ services: { docs: { url: 'https://mcp.docs.example.com/v1/mcp' } }, problems: {} });
    expect(pastedServices('{"type":"http","url":"https://api.example.com/mcp"}')).toMatchObject({ services: { example: { url: 'https://api.example.com/mcp' } } });
  });

  it('as people write it: comments, trailing commas, in a code block; an address with two slashes stays whole', () => {
    expect(
      pastedServices('```json\n{\n  // the tracker\n  "mcpServers": {\n    "docs": { "url": "https://docs.example/mcp", /* mine */ "headers": { "Authorization": "Bearer a//b,}" }, },\n  },\n}\n```'),
    ).toEqual({ services: { docs: { url: 'https://docs.example/mcp', headers: { Authorization: 'Bearer a//b,}' } } }, problems: {} });
  });

  it('names without quotes and single quotes, as some files are written; what is inside quotes stays', () => {
    expect(pastedServices("{ mcpServers: { docs: { url: 'https://docs.example/mcp', headers: { $key: 'say \"a\", it\\'s // b, c: d', Two: \"it's {x: 1,}\" } } } }")).toEqual({
      services: { docs: { url: 'https://docs.example/mcp', headers: { $key: 'say "a", it\'s // b, c: d', Two: "it's {x: 1,}" } } },
      problems: {},
    });
  });

  it('a name code can call is made of any other; one entry that cannot be used is said, the others still are', () => {
    expect(pastedServices(`{"mcpServers":{"My Tracker (beta)":${inner},"日历":{"command":"npx","args":["calendar-mcp"]},"bad":{"args":[]}}}`)).toEqual({
      services: { My_Tracker_beta: tracker, calendar: { command: 'npx', args: ['calendar-mcp'] } },
      problems: { bad: 'it has neither a command nor an address' },
    });
  });

  it('nothing in it, or no JSON: said', () => {
    expect(pastedServices('')).toBe('empty');
    expect(pastedServices('{"mcpServers": {"a": ')).toBe('not-json');
    expect(pastedServices('npm install tracker')).toBe('not-json');
    expect(pastedServices('{"name":"x","version":"1"}')).toBe('nothing');
    expect(pastedServices('{"mcpServers":{}}')).toBe('nothing');
    expect(pastedServices('[1,2]')).toBe('nothing');
  });
});

describe('a command line, as words and back', () => {
  it('quotes hold words together; a path of Windows stays as it is', () => {
    expect(splitLine('-y  tracker-mcp "/Users/me/my files" \'a "b"\' ""')).toEqual(['-y', 'tracker-mcp', '/Users/me/my files', 'a "b"', '']);
    expect(splitLine('C:\\Tools\\server.exe --root "C:\\My Files"')).toEqual(['C:\\Tools\\server.exe', '--root', 'C:\\My Files']);
    expect(splitLine('--json="{\\"a\\": 1}"')).toEqual(['--json={"a": 1}']);
    expect(splitLine('   ')).toEqual([]);
    for (const words of [['-y', 'a b', '', '桌面 文件'], ['a"b c', "it's", 'C:\\x y\\', '{"a": "b c"}'], ['plain']]) expect(splitLine(joinLine(words))).toEqual(words);
  });
});
