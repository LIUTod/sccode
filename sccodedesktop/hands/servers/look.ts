/**
 * What is read on a server, and how. A shell there is given this script on its input: it says how the server stands,
 * once for each line it is sent, and ends with the connection. It only reads: nothing is written there, nothing is
 * installed, no port is opened, and it asks for no more rights than the account has that signed in.
 *
 * The account's login shell may be any, and may print a greeting: the script is read by `sh`, and what counts stands
 * between marks with a word of this connection's own.
 */

/** What else is wanted with a look: `p`, which programs use the most; `s`, the services and containers. */
export type Wanted = 'p' | 's';

/**
 * The script. All of it is one function, called in its last line, so the shell has read it to its end before it reads
 * what it is sent. A list of disks that another machine holds could wait for that machine without an end: only this
 * one's own are asked for.
 */
export const lookScript = (mark: string, proc = '/proc', release = '/etc/os-release'): string => `sccode_look() {
LC_ALL=C; export LC_ALL
if [ ! -r ${proc}/stat ] || [ ! -r ${proc}/meminfo ]; then echo "@${mark} other $(uname -s 2>/dev/null)"; return; fi
echo "@${mark} here"
# One that gives no answer is not waited for, where that can be said.
limit=; timeout 1 true </dev/null 2>/dev/null && limit='timeout 5'
grep -E '^(NAME|VERSION_ID)=' ${release} 2>/dev/null
echo "ip $SSH_CONNECTION"
echo "@${mark} ready"
while read -r wanted; do
echo "@${mark} begin"
{
grep '^cpu' ${proc}/stat
grep -E '^(MemTotal|MemFree|MemAvailable|Buffers|Cached):' ${proc}/meminfo
echo "up $(cat ${proc}/uptime)"
grep ':' ${proc}/net/dev
{ df -kPl 2>/dev/null || df -kP / 2>/dev/null; } | grep '^/'
df -kP / 2>/dev/null | tail -n 1 | sed 's/^/root /'
sed -n 's/^[^ ]* \\([^ ]*\\) \\([^ ]*\\) ro[, ].*/ro \\2 \\1/p' ${proc}/mounts 2>/dev/null
case $wanted in *p*)
cat ${proc}/[0-9]*/stat 2>/dev/null | awk '{ from = index($0, "("); if (from == 0 || !match($0, /\\) [A-Za-z] /)) next; name = substr($0, from + 1, RSTART - from - 1); split(substr($0, RSTART + 2), f, " "); cpu[name] += f[12] + f[13]; mem[name] += f[22] } END { for (name in cpu) print "ps " cpu[name] "\\t" mem[name] "\\t" name }'
echo "page $(getconf PAGESIZE 2>/dev/null)";;
esac
case $wanted in *s*)
late=; units=; held=
if command -v systemctl >/dev/null 2>&1; then
units=$($limit systemctl list-units --type=service --state=running,failed,activating --plain --no-legend --no-pager 2>/dev/null) || [ $? -lt 124 ] || late=1
units=$(printf '%s\\n' "$units" | awk '{ print $1 }')
[ -z "$units" ] || units=$($limit systemctl show --no-pager -p Id,ActiveState,SubState,NRestarts,ActiveEnterTimestampMonotonic -- $units 2>/dev/null) || [ $? -lt 124 ] || late=1
fi
if command -v docker >/dev/null 2>&1; then held=$($limit docker ps -a --format '{{.Names}}|{{.Status}}' 2>/dev/null) || [ $? -lt 124 ] || late=1; fi
[ -n "$late" ] || printf 'services\\n%s\\ncontainers\\n%s\\n' "$units" "$held";;
esac
} </dev/null
echo "@${mark} end"
done
}
sccode_look
`;

/** A counter of the processors: how long they were at work, and in all. */
interface Clock {
  readonly busy: number;
  readonly all: number;
}
export interface Service {
  readonly name: string;
  readonly kind: 'service' | 'container';
  readonly is: 'ok' | 'wait' | 'bad';
  /** For how long it runs, in seconds, when that is known. */
  readonly up?: number;
  /** How often it was begun again by itself. */
  readonly again?: number;
}
/** One look, as it was printed. */
export interface Look {
  readonly clock: Clock;
  readonly cores: number;
  /** Bytes, each. */
  readonly memory: { readonly used: number; readonly all: number };
  /** The fullest of its disks. */
  readonly disk: { readonly used: number; readonly all: number; readonly at: string };
  /** Bytes that came and went since it was started. */
  readonly net: { readonly down: number; readonly up: number };
  /** Seconds since it was started. */
  readonly up: number;
  /** By program: the time of the processors it used (in the ticks of the clock), and its memory in bytes. */
  readonly programs?: ReadonlyMap<string, { readonly ticks: number; readonly memory: number }>;
  /** Those worth a line, and how many others of the system's own are well. */
  readonly services?: { readonly list: readonly Service[]; readonly others: number };
}

/** What the first line says of it, before any look. */
export interface Greeting {
  readonly system: string;
  /** Its address, as the connection has it. */
  readonly ip?: string;
}

/** `Debian GNU/Linux` and `12`: `Debian 12`. */
export function greetingOf(lines: readonly string[]): Greeting {
  const said = (name: string): string => /^(["']?)(.*)\1$/.exec(lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1).trim() ?? '')?.[2] ?? '';
  const system = `${said('NAME').replace(/\s+(?:GNU\/)?Linux\b/, '')} ${said('VERSION_ID')}`.trim();
  const ip = lines.find((line) => line.startsWith('ip '))?.split(/\s+/)[3];
  return { system: system === '' ? 'Linux' : system, ...(ip === undefined || ip === '' ? {} : { ip }) };
}

/** Those a system brings along, whatever the server is for: named only when one is not well. */
const SYSTEMS =
  /^(?:systemd-.*|getty@.*|serial-getty@.*|user@.*|user-runtime-dir@.*|dbus(?:-broker)?|crond?|anacron|atd|r?syslog(?:-ng)?|rsyslogd|sshd?|sshd?@.*|polkit|networkd-dispatcher|NetworkManager.*|networking|wpa_supplicant|firewalld|ufw|multipathd|snapd.*|ModemManager|udisks2|upower|unattended-upgrades|accounts-daemon|chronyd?|ntpd?|ntpsec|irqbalance|packagekit|fwupd.*|qemu-guest-agent|open-vm-tools|vmtoolsd|vgauth|cloud-.*|containerd|docker|auditd|tuned|thermald|rtkit-daemon|acpid|smartd|lvm2-.*|mdmonitor|iscsid?|rpcbind|gssproxy|sssd.*|nscd|haveged|rngd|kdump|apport|whoopsie|amazon-ssm-agent|snap\.amazon-ssm-agent.*|google-.*|gce-.*|waagent|walinuxagent|hv-.*|aliyun.*|AssistDaemon|aegis|cloudmonitor|tat_agent|YDService)$/;
/** Interfaces that only pass on what another one of the same machine carries. */
const INNER = /^(?:lo|docker\d*|podman|lxc|br-|br\d|vmbr|fw(?:br|ln|pr)|veth|virbr|cni|flannel|cali|tunl|kube|vnet|vxlan|vlan|ifb|dummy|bond|team|tap|tun|wg|tailscale|zt|ppp)|\.\d+$/;

const kilobytes = (text: string | undefined): number => Number(text ?? 0) * 1024;

/** `Up 3 days (healthy)`: how it stands, and for how long. One that ended and stays so is no news: undefined. */
function containerOf(name: string, status: string): Service | undefined {
  const kind = 'container';
  if (/^Restarting/.test(status)) return { name, kind, is: 'bad' };
  if (!/^Up\b/.test(status)) return undefined;
  const [, count, unit] = /^Up (?:About )?(an?|\d+|Less than a) (second|minute|hour|day|week|month|year)/.exec(status) ?? [];
  const seconds = { second: 1, minute: 60, hour: 3_600, day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000 }[unit ?? ''];
  const up = seconds === undefined ? undefined : (/^\d+$/.test(count!) ? Number(count) : 1) * seconds;
  return { name, kind, is: status.includes('(unhealthy)') ? 'wait' : 'ok', ...(up === undefined ? {} : { up }) };
}

/** What `systemctl show` prints: a block for each, its properties a line. */
function unitsOf(lines: readonly string[], up: number): { readonly list: readonly Service[]; readonly others: number } {
  const list: Service[] = [];
  let others = 0;
  for (const block of lines.join('\n').split(/\n\n+/)) {
    const its = Object.fromEntries(block.split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const id = its['Id'];
    if (id === undefined || !id.endsWith('.service')) continue;
    const name = id.slice(0, -'.service'.length).replace(/\\x([0-9a-f]{2})/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
    const again = Number(its['NRestarts'] ?? 0);
    const is = its['ActiveState'] === 'failed' || its['SubState'] === 'auto-restart' ? 'bad' : its['ActiveState'] === 'active' ? 'ok' : 'wait';
    if (is === 'ok' && SYSTEMS.test(name)) others += 1;
    else {
      const since = Number(its['ActiveEnterTimestampMonotonic'] ?? 0) / 1e6;
      list.push({ name, kind: 'service', is, ...(is === 'ok' && since > 0 && since <= up ? { up: Math.round(up - since) } : {}), ...(again > 0 ? { again } : {}) });
    }
  }
  return { list, others };
}

/** What one look printed, between its marks; undefined when it is not whole. */
export function readLook(lines: readonly string[]): Look | undefined {
  const at = (name: string): number => lines.indexOf(name);
  const [services, containers] = [at('services'), at('containers')];
  const before = services === -1 ? lines : lines.slice(0, services);
  const processors = before.filter((line) => line.startsWith('cpu'));
  const ticks = processors[0]?.split(/\s+/).slice(1, 9).map(Number);
  const memory = Object.fromEntries(
    before.flatMap((line) => {
      const [, name, count] = /^(\w+):\s+(\d+) kB$/.exec(line) ?? [];
      return name === undefined ? [] : [[name, kilobytes(count)]];
    }),
  ) as Record<string, number | undefined>;
  const total = memory['MemTotal'];
  const up = Number(before.find((line) => line.startsWith('up '))?.split(' ')[1]);
  if (ticks === undefined || ticks.length < 4 || ticks.some(Number.isNaN) || total === undefined || Number.isNaN(up)) return undefined;
  const all = ticks.reduce((sum, one) => sum + one, 0);
  const free = memory['MemAvailable'] ?? (memory['MemFree'] ?? 0) + (memory['Buffers'] ?? 0) + (memory['Cached'] ?? 0);
  // `df` in 1024-byte blocks: device, all, used, free, share, where. What is free is without what only root may use, so
  // the two together are what there is for the others: as `df` reckons its share.
  /** Where what is made whole and only read is mounted: discs, and pictures of a system. */
  const images = new Set(before.flatMap((line) => /^ro (?:iso9660|udf|squashfs|erofs|cramfs|romfs) (\/.*)$/.exec(line)?.[1]?.replace(/\\([0-7]{3})/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 8))) ?? []));
  const disks = before.flatMap((line) => {
    const [, device, , used, left, , where] = /^(?:root )?(\S.*?)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\/.*)$/.exec(line) ?? [];
    if (device === undefined || /^\/dev\/loop/.test(device) || /^\/(?:boot|snap)\b/.test(where!)) return [];
    return [{ used: kilobytes(used), all: kilobytes(used) + Math.max(0, kilobytes(left)), at: where! }];
  });
  const asMade = ({ used, all, at: where }: (typeof disks)[number]): boolean => used === all && images.has(where);
  const disk = disks.filter((one) => one.all > 0).sort((a, b) => Number(asMade(a)) - Number(asMade(b)) || b.used / b.all - a.used / a.all)[0];
  if (disk === undefined) return undefined;
  const net = { down: 0, up: 0 };
  for (const line of before) {
    const [, name, counts] = /^\s*([\w.@-]+):\s*(\d+(?:\s+\d+){9,})\s*$/.exec(line) ?? [];
    if (name === undefined || INNER.test(name)) continue;
    const numbers = counts!.split(/\s+/).map(Number);
    net.down += numbers[0]!;
    net.up += numbers[8]!;
  }
  const page = Number(before.find((line) => line.startsWith('page '))?.slice(5)) || 4096;
  const ps = before.flatMap((line) => {
    const [, cpu, pages, name] = /^ps (\S+)\t(\S+)\t(.*)$/.exec(line) ?? [];
    return name === undefined ? [] : [[name, { ticks: Number(cpu), memory: Number(pages) * page }] as const];
  });
  const units = services === -1 ? undefined : unitsOf(lines.slice(services + 1, containers === -1 ? undefined : containers), up);
  const held = containers === -1 ? [] : lines.slice(containers + 1).flatMap((line) => (line.includes('|') ? (containerOf(line.slice(0, line.indexOf('|')), line.slice(line.indexOf('|') + 1)) ?? []) : []));
  const rank = { bad: 0, wait: 1, ok: 2 };
  return {
    // Waiting for a disk is not work: it counts as idle, as `top` has it.
    clock: { busy: all - ticks[3]! - (ticks[4] ?? 0), all },
    cores: Math.max(1, processors.length - 1),
    memory: { used: Math.max(0, total - free), all: total },
    disk,
    net,
    up,
    ...(ps.length === 0 ? {} : { programs: new Map(ps) }),
    ...(units === undefined ? {} : { services: { list: [...held, ...units.list].sort((a, b) => rank[a.is] - rank[b.is]), others: units.others } }),
  };
}

/** The share of the processors that was at work between two looks; undefined when no time passed, or it was started again meanwhile. */
export function busyBetween(before: Look, now: Look): number | undefined {
  const all = now.clock.all - before.clock.all;
  const busy = now.clock.busy - before.clock.busy;
  return all <= 0 || busy < 0 ? undefined : Math.min(1, busy / all);
}

/** The program that uses the most of what is over its line, by its name; `of`: the share of the processors, or bytes. */
export function mostOf(what: 'cpu' | 'memory', before: Look | undefined, now: Look): { readonly name: string; readonly of: number } | undefined {
  if (now.programs === undefined) return undefined;
  if (what === 'cpu' && before?.programs === undefined) return undefined;
  const all = before === undefined ? 0 : now.clock.all - before.clock.all;
  let most: { readonly name: string; readonly of: number } | undefined;
  for (const [name, its] of now.programs) {
    const of = what === 'memory' ? its.memory : all <= 0 ? 0 : (its.ticks - (before?.programs?.get(name)?.ticks ?? its.ticks)) / all;
    if (of > (most?.of ?? 0)) most = { name, of };
  }
  return most;
}
