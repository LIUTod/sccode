/**
 * What a command does on a server that runs Windows: whether it only looks, and what it takes away there. Its shell is
 * `cmd` or PowerShell, which read one line in two ways, so a line counts as looking only where both make the same of
 * it; anything else is asked about.
 */

import { looksOnly } from './looks.ts';
import { holdsKeys } from './secrets.ts';

/** What goes nowhere, and a condition of one property against one word: the rest of what these signs do is not read. */
const NOWHERE = /\s*(?:[12]?>\s*(?:nul|\$null)|2>&1)(?=\s|$|[|;&])/gi;
const WORD = String.raw`(?:'[^'"&|;<>%^\x60$]*'|"[^'"&|;<>%^\x60$]*"|\$(?:true|false|null)|[\w.:*-]+)`;
const ONE = String.raw`\$_\.\w+\s+-i?(?:eq|ne|gt|lt|ge|le|like|notlike|match|notmatch|contains)\s+${WORD}`;
const CONDITION = new RegExp(String.raw`(\b(?:where-object|where)|\?)\s*\{\s*${ONE}(?:\s+-(?:and|or)\s+${ONE})*\s*\}`, 'gi');
/** Read otherwise by the one than by the other, or more than a word to one of them; and quotes other than the plain ones, which PowerShell takes for such. */
const SIGNS = /[%^<>(){}$@`\r\n]|[\u2018-\u201f]/;

interface Part {
  readonly text: string;
  /** It is handed what the one before it found. */
  readonly piped: boolean;
}
/** The commands of a line, as both read it: apart at `|`, `;`, `&`, `&&`, `||` outside double quotes. */
function apart(line: string): readonly Part[] | undefined {
  if (line.includes('"') && line.includes("'")) return undefined;
  const parts = [{ text: '', after: '' }];
  let quoted = false;
  for (const sign of line) {
    if (sign === '"') quoted = !quoted;
    if (quoted || !/[|;&]/.test(sign)) parts.at(-1)!.text += sign;
    else if (parts.at(-1)!.text.trim() === '' && parts.length > 1) parts.at(-1)!.after += sign;
    else parts.push({ text: '', after: sign });
  }
  return quoted ? undefined : parts.map(({ text, after }) => ({ text: text.trim(), piped: after === '|' })).filter(({ text }) => text !== '');
}
const wordsOf = (part: string): readonly string[] => (part.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map((word) => word.replace(/["']/g, ''));

const PLAIN = /^[^/]*$/;
/** Programs of the system's own that look, each with what may follow it; the words of an option are in it too. */
const PROGRAMS: Readonly<Record<string, (rest: readonly string[]) => boolean>> = (() => {
  const any = (): boolean => true;
  const alone = (rest: readonly string[]): boolean => rest.length === 0;
  const only = (options: RegExp) => (rest: readonly string[]): boolean => rest.every((word) => options.test(word));
  /** Of any words, but none that has it ask another machine, or as somebody else. */
  const here = (rest: readonly string[]): boolean => !rest.some((word) => /^[/-](?:s|u|p|r|un|pw)(?::|$)/i.test(word));
  const first = (does: RegExp) => (rest: readonly string[]): boolean => does.test(rest[0] ?? '') && here(rest);
  return {
    dir: any, type: any, more: any, find: any, findstr: any, tree: any, cd: any, echo: any, ver: alone, vol: any, hostname: alone,
    whoami: only(/^\/(?:all|user|groups|priv|fo|nh|upn|fqdn|logonid)$|^(?:list|table|csv)$/i),
    systeminfo: here,
    tasklist: here,
    driverquery: here,
    quser: alone,
    query: (rest) => /^(?:user|session|process|termserver)$/i.test(rest[0] ?? '') && !rest.some((word) => /^\/server/i.test(word)),
    ipconfig: only(/^\/(?:all|allcompartments|displaydns)$/i),
    netstat: only(/^-[abefnopqrstxy]+$|^(?:tcp|udp|tcpv6|udpv6|ip|ipv6)$|^\d+$/i),
    arp: only(/^-[ag]$/i),
    route: (rest) => rest.length > 0 && only(/^(?:print|-4|-6)$/i)(rest),
    // `sc` alone is another command in PowerShell, which writes.
    'sc.exe': (rest) => /^(?:query|queryex|qc|qdescription|qfailure|qtriggerinfo)$/i.test(rest[0] ?? ''),
    net: (rest) => (rest.length === 1 && /^(?:start|accounts|share|session|user|localgroup|statistics)$/i.test(rest[0]!)) || (rest.length === 2 && /^(?:localgroup|statistics)$/i.test(rest[0]!) && PLAIN.test(rest[1]!)),
    schtasks: first(/^\/query$/i),
    wevtutil: (rest) => /^(?:qe|query-events|gl|get-log|el|enum-logs|gli|get-log-info)$/i.test(rest[0] ?? '') && !rest.some((word) => /^[/-](?:r|remote|u|username|p|password|a|authentication|bm|bookmark|sbm|savebookmark)(?::|$)/i.test(word)),
    wmic: (rest) => /^[a-z]+$/i.test(rest[0] ?? '') && rest.some((word) => /^(?:get|list)$/i.test(word)) && !rest.some((word) => /^(?:call|create|delete|set|assoc)$/i.test(word) || (/^[/-]/.test(word) && !/^\/(?:value|format:(?:list|csv|table|value))$/i.test(word))),
    chcp: only(/^\d+$/),
    date: only(/^\/t$/i),
    time: only(/^\/t$/i),
  };
})();
/** In `date /t` and the like the option is needed: without one they wait for a new date, or set it. */
const NEEDS: ReadonlySet<string> = new Set(['date', 'time']);

const THINGS = 'Process Service ChildItem Content Item ItemProperty CimInstance WmiObject WinEvent EventLog Volume Disk Partition PhysicalDisk PSDrive NetTCPConnection NetUDPEndpoint NetIPAddress NetIPConfiguration NetAdapter NetAdapterStatistics NetRoute NetFirewallRule NetFirewallProfile DnsClientServerAddress HotFix ComputerInfo Date Uptime Counter ScheduledTask ScheduledTaskInfo LocalUser LocalGroup LocalGroupMember WindowsFeature Location TimeZone Culture Host Command Module Acl FileHash SmbShare Website WebBinding WebApplication WebAppPoolState IISSite IISAppPool MpComputerStatus';
const CMDLETS: ReadonlySet<string> = new Set([
  ...THINGS.split(' ').map((thing) => `get-${thing.toLowerCase()}`),
  ...'test-path resolve-path select-object where-object sort-object group-object measure-object format-table format-list format-wide out-string select-string convertto-json convertto-csv convertto-html convertfrom-json write-output'.split(' '),
  // The short names of these.
  ...'gps gsv gci gc gi gcim gwmi ls cat ps pwd select where sort group measure ft fl fw sls'.split(' '),
]);
/** Of a cmdlet: what has it ask another machine or as somebody else, go on by itself, or keep what it found. The beginning of such a name is enough for it. */
const ELSEWHERE = ['computername', 'cn', 'cimsession', 'credential', 'session', 'asjob', 'connectionuri', 'outvariable', 'pipelinevariable', 'errorvariable'];
const goesElsewhere = (word: string): boolean => {
  const name = /^-([a-z]+)/i.exec(word)?.[1]?.toLowerCase();
  return name !== undefined && ELSEWHERE.some((one) => one.startsWith(name));
};
/** What is no file: the variables of its environment, its registry, a certificate, a folder of another machine. */
const NO_FILE = /^(?:env|hk\w+|registry|cert|variable|wsman|function|alias):|::|^(?:\\\\|\/\/)/i;
/** Where Windows keeps its accounts' passwords. */
const ITS_KEYS = /system32[\\/]config[\\/]|ntds\.dit|[\\/]microsoft[\\/](?:credentials|protect|vault)[\\/]|(?:web|applicationhost)\.config$|unattend\.xml$/i;

const POWERSHELL = /^(?:(?:powershell|pwsh)(?:\.exe)?(?:\s+-(?:NoProfile|NonInteractive|NoLogo|nop|noni|(?:ExecutionPolicy|ep)\s+\w+))*\s+-(?:Command|c)|powershell(?:\.exe)?(?:\s+-(?:NoProfile|NonInteractive|NoLogo|nop|noni))*)\s+(?:"([^"]*)"|([^"-][^"]*))$/i;
const CMD = /^cmd(?:\.exe)?\s+\/c\s+(?:"([^"]*)"|([^"]*))$/i;

/** Whether a line only looks at a server of Windows, by its own words: none of a file that holds keys. */
export function looksAtWindows(line: string, depth = 0): boolean {
  const text = line.trim();
  const inner = (POWERSHELL.exec(text) ?? CMD.exec(text))?.slice(1).find((one) => one !== undefined);
  if (inner !== undefined) return depth < 2 && looksAtWindows(inner, depth + 1);
  const plain = text.replace(NOWHERE, '').replace(CONDITION, '$1 a');
  if (SIGNS.test(plain)) return false;
  const parts = apart(plain);
  return parts !== undefined && parts.length > 0 && parts.every(looks);
}
/** Those that print what is in files, and those that hand a list of files on. */
const READS = /^(?:type|more|find|findstr|cat|gc|get-content|sls|select-string|gi|get-item)$/;
const HANDED = /^(?:type|cat|gc|get-content|sls|select-string)$/;
const LISTS = /^(?:dir|ls|gci|get-childitem|gi|get-item|resolve-path)$/;
/** A pattern may take in a file that holds keys, unless it ends as those do not: `*.log`. */
const mayHold = (word: string): boolean => /[*?[]/.test(word) && (!/\.[a-z]{2,}$/i.test(word) || /\.(?:env|pem|key|ppk|json|config|xml|ya?ml|ini|conf)$/i.test(word));
function looks({ text: part, piped }: Part, at: number, all: readonly Part[]): boolean {
  const [head = '', ...rest] = wordsOf(part);
  // One in quotes is a word to print, or a program by its path.
  if (part.startsWith('"') || part.startsWith("'")) return false;
  const nameOf = (word: string): string => word.toLowerCase().replace(/^(?!sc\.exe$)(.*)\.exe$/, '$1');
  const name = nameOf(head);
  const named = rest.flatMap((word) => word.replace(/^-\w+:/, '').split(','));
  if (named.some((word) => NO_FILE.test(word) || holdsKeys(`/${word}`) || ITS_KEYS.test(word) || (READS.test(name) && mayHold(word)))) return false;
  // The files that a list hands on are not told here.
  if (piped && HANDED.test(name) && all.slice(0, at).some(({ text }) => LISTS.test(nameOf(wordsOf(text)[0] ?? '')))) return false;
  if (name === '?') return true;
  if (CMDLETS.has(name)) return !rest.some((word) => goesElsewhere(word) || /^[/-]o(?:ut(?:put)?)?$/i.test(word));
  if (Object.hasOwn(PROGRAMS, name)) return PROGRAMS[name]!(rest) && !(NEEDS.has(name) && rest.length === 0);
  // The same programs there as anywhere: containers, a repository.
  return /^(?:docker|git)$/.test(name) && !part.includes('\\') && looksOnly(part, { cwd: '/', dialect: 'posix', user: '/', there: true })?.unnamed.length === 0;
}

const TAKES_AWAY = /^(?:del|erase|remove-item|ri|rd|rmdir|clear-content|clear-disk|clear-recyclebin|format-volume|remove-partition|remove-website|remove-localuser|remove-vm|format)$/i;
/** What a line of Windows deletes there, as it is named; undefined when it deletes nothing. Gone by its text, so that one this reads no further is not passed over. */
export function takenAwayInWindows(line: string, depth = 0): readonly string[] | undefined {
  const inner = depth > 2 ? undefined : /^(?:powershell|pwsh|cmd)(?:\.exe)?(?=\s)[\s\S]*?(?:\s(?:-c(?:ommand)?|\/c|\/k)\s+|\s(?=["']))(?:"([\s\S]*)"|'([\s\S]*)'|([\s\S]*))$/i.exec(line.trim());
  if (inner !== undefined && inner !== null) return takenAwayInWindows(inner[1] ?? inner[2] ?? inner[3] ?? '', depth + 1);
  for (const part of line.match(/(?:"[^"]*"|'[^']*'|[^|;&(){}\r\n"'])+/g) ?? []) {
    const [head = '', ...rest] = wordsOf(part.trim());
    const name = head.replace(/\.exe$/i, '');
    if (!TAKES_AWAY.test(name)) continue;
    // `rmdir` alone takes an empty folder, on any system; `format` is a word like others, but before a drive.
    if (/^(?:rd|rmdir)$/i.test(name) && !rest.some((word) => /^\/s$/i.test(word) || /^-r/i.test(word))) continue;
    if (/^format$/i.test(name) && !/^[a-z]:/i.test(rest[0] ?? '')) continue;
    return rest.filter((word) => !/^[/-]\w/.test(word));
  }
  return undefined;
}
