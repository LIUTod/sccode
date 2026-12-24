// The processes under some of them, as the system knows them: what the app and all it runs take. Memory is what a
// process alone takes (`own`), which can be added up, and what of it stands in memory now with what it shares with
// others (`resident`), which counts the shared part once for each. On macOS `ps` runs as another user, which is refused
// where programs are shut in: the system's own library is asked instead.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { arch } from 'node:os';

const MB = 1_048_576;
const run = (program, args) => execFileSync(program, args, { encoding: 'utf8', maxBuffer: 256 * MB, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });

/** Two structures of the system for each number given: what a process is (136 bytes), and what it used (160). */
const MAC = `ObjC.import('Foundation');
ObjC.bindFunction('proc_pidinfo', ['int', ['int', 'int', 'unsigned long', 'void *', 'int']]);
ObjC.bindFunction('proc_pid_rusage', ['int', ['int', 'int', 'void *']]);
function run(numbers) {
  const all = $.NSMutableData.dataWithLength(0);
  for (const pid of numbers.map(Number)) {
    const info = $.NSMutableData.dataWithLength(136);
    const used = $.NSMutableData.dataWithLength(160);
    if ($.proc_pidinfo(pid, 3, 0, info.mutableBytes, 136) !== 136 || $.proc_pid_rusage(pid, 2, used.mutableBytes) !== 0) continue;
    all.appendData(info);
    all.appendData(used);
  }
  return all.base64EncodedStringWithOptions(0).js;
}`;
function onMac() {
  const numbers = run('/usr/bin/pgrep', ['-a', '-U', String(process.getuid()), '.']).trim().split('\n');
  const bytes = Buffer.from(run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', MAC, ...numbers]).trim(), 'base64');
  // Time is told in the clock's own ticks: 24 million a second on Apple's processors, a thousand million on Intel's.
  const tick = arch() === 'arm64' ? 125 / 3 : 1;
  return Array.from({ length: bytes.length / 296 }, (_, n) => {
    const at = n * 296;
    const long = (from) => Number(bytes.readBigUInt64LE(at + 136 + from));
    return {
      pid: bytes.readUInt32LE(at + 12),
      parent: bytes.readUInt32LE(at + 16),
      name: bytes.subarray(at + 64, at + 96).toString('utf8').replace(/\0.*/s, '') || bytes.subarray(at + 48, at + 64).toString('utf8').replace(/\0.*/s, ''),
      began: Number(bytes.readBigUInt64LE(at + 120)),
      seconds: ((long(16) + long(24)) * tick) / 1e9,
      own: long(72) / MB,
      resident: long(64) / MB,
    };
  });
}

function onLinux() {
  return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
    try {
      const said = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const name = said.slice(said.indexOf('(') + 1, said.lastIndexOf(')'));
      const rest = said.slice(said.lastIndexOf(')') + 2).split(' ');
      // Shared pages in equal shares, and what was put on the disk; not to be read for other people's processes.
      const memory = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
      const of = (what) => Number(new RegExp(`^${what}:\\s+(\\d+)`, 'm').exec(memory)?.[1] ?? 0) / 1024;
      return [{ pid: Number(pid), parent: Number(rest[1]), name, began: Number(rest[19]), seconds: (Number(rest[11]) + Number(rest[12])) / 100, own: of('Pss') + of('SwapPss'), resident: of('Rss') }];
    } catch {
      return [];
    }
  });
}

function onWindows() {
  const asked = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,@{n='Began';e={if($_.CreationDate){$_.CreationDate.ToFileTimeUtc()}else{0}}},KernelModeTime,UserModeTime,PrivatePageCount,WorkingSetSize | ConvertTo-Json -Compress";
  return JSON.parse(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', asked])).map((one) => ({
    pid: one.ProcessId,
    parent: one.ParentProcessId,
    name: one.Name,
    began: one.Began,
    seconds: (one.KernelModeTime + one.UserModeTime) / 1e7,
    own: one.PrivatePageCount / MB,
    resident: one.WorkingSetSize / MB,
  }));
}

export const all = process.platform === 'darwin' ? onMac : process.platform === 'win32' ? onWindows : onLinux;

/** Those of `roots` and everything under them, each with the root it is under (`root`) and the chain of names from there (`path`). */
export function under(roots, table = all()) {
  const found = new Map(table.filter((one) => roots.includes(one.pid)).map((one) => [one.pid, { ...one, root: one.pid, path: [] }]));
  for (let before = -1; before < found.size; ) {
    before = found.size;
    for (const one of table) {
      const parent = found.get(one.parent);
      if (found.has(one.pid) || parent === undefined) continue;
      found.set(one.pid, { ...one, root: parent.root, path: [...parent.path, one.name] });
    }
  }
  return [...found.values()];
}

/** Of processes seen before, those there still: the same ones, not others given their numbers since. */
export function still(before, table = all()) {
  return before.filter((one) => table.some((now) => now.pid === one.pid && now.began === one.began));
}
