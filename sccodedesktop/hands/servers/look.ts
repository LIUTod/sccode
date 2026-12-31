/**
 * What is read on a server, and how. A shell there is given a script on its input: it says how the server stands, once
 * for each line it is sent, and ends with the connection. It only reads: nothing is written there, nothing is
 * installed, no port is opened, and it asks for no more rights than the account has that signed in.
 *
 * On Linux, macOS and other systems of their kind it is read by `sh`, whatever the account's login shell is; on Windows
 * by the PowerShell that comes with it (`lookwindows.ts`), which says the same in the same lines. The login shell may
 * print a greeting: what counts stands between marks with a word of this connection's own.
 */

/** What else is wanted with a look: `o`, the ports programs take connections at; `p`, which programs use the most; `s`, the services and containers. */
export type Wanted = 'o' | 'p' | 's';

/**
 * The script for `sh`. It is functions, called in its last line, so the shell has read it to its end before it reads
 * what it is sent. A list of disks that another machine holds could wait for that machine without an end: only this
 * one's own are asked for. A system it cannot read says its name, and is there all the same.
 */
export const lookScript = (mark: string, proc = '/proc', release = '/etc/os-release', panel = '/www/server'): string => `sccode_linux() {
grep '^cpu' ${proc}/stat
grep -E '^(MemTotal|MemFree|MemAvailable|Buffers|Cached):' ${proc}/meminfo
echo "up $(cat ${proc}/uptime)"
grep ':' ${proc}/net/dev
{ df -kPl 2>/dev/null || df -kP / 2>/dev/null; } | grep '^/'
df -kP / 2>/dev/null | tail -n 1 | sed 's/^/root /'
sed -n 's/^[^ ]* \\([^ ]*\\) \\([^ ]*\\) ro[, ].*/ro \\2 \\1/p' ${proc}/mounts 2>/dev/null
case $1 in *p*)
cat ${proc}/[0-9]*/stat 2>/dev/null | awk '{ from = index($0, "("); if (from == 0 || !match($0, /\\) [A-Za-z] /)) next; name = substr($0, from + 1, RSTART - from - 1); split(substr($0, RSTART + 2), f, " "); cpu[name] += f[12] + f[13]; mem[name] += f[22] } END { for (name in cpu) print "ps " cpu[name] "\\t" mem[name] "\\t" name }'
echo "page $(getconf PAGESIZE 2>/dev/null)";;
esac
case $1 in *o*)
echo listens
sccode_within ss -ltnp 2>/dev/null | awk '$1 == "LISTEN" { by = ""; if (match($0, /[(]"[^"]+"/)) by = substr($0, RSTART + 2, RLENGTH - 3); print "listen", $4, by }'
cat ${proc}/net/tcp ${proc}/net/tcp6 2>/dev/null | awk '$4 == "0A" { print "listen", $2 }';;
esac
}
# A hosting panel starts its programs by scripts of its own, and the system's list has them wrong or not at all. One that
# was stopped takes its process file away; one that ended by itself leaves it.
sccode_panel_one() {
name=$1; as=$2; is=; shift 2
for file in "$@"; do
[ -r "$file" ] || continue
[ -n "$is" ] || is=bad
pid=; read -r pid <"$file"
runs=$(cat ${proc}/"\${pid:-none}"/comm 2>/dev/null)
[ -n "$runs" ] || continue
case "|$as|" in '||'|*"|$runs|"*) is=ok;; esac
done
[ -z "$is" ] || echo "svc $is - 1 $name"
}
sccode_panel() {
[ -d ${panel}/panel ] || return 0
sccode_panel_one nginx nginx ${panel}/nginx/logs/nginx.pid
sccode_panel_one httpd httpd ${panel}/apache/logs/httpd.pid
sccode_panel_one mysqld 'mysqld|mariadbd' ${panel}/data/*.pid
sccode_panel_one redis redis-server ${panel}/redis/redis.pid /var/run/redis_6379.pid
sccode_panel_one memcached memcached /var/run/memcached.pid
sccode_panel_one pure-ftpd pure-ftpd /var/run/pure-ftpd.pid
sccode_panel_one bt '' ${panel}/panel/logs/panel.pid
for one in ${panel}/php/*/var/run/php-fpm.pid; do
version=\${one#${panel}/php/}
sccode_panel_one "php-fpm-\${version%%/*}" php-fpm "$one"
done
}
sccode_linux_services() {
sccode_panel
command -v systemctl >/dev/null 2>&1 || return 0
units=$(sccode_within systemctl list-units --type=service --state=running,failed,activating --plain --no-legend --no-pager 2>/dev/null) || [ $? -lt 124 ] || return 124
units=$(printf '%s\\n' "$units" | awk '{ print $1 }')
[ -z "$units" ] || sccode_within systemctl show --no-pager -p Id,ActiveState,SubState,NRestarts,ActiveEnterTimestampMonotonic -- $units 2>/dev/null
}
# macOS counts nothing up that it would tell: how busy it is, is measured for a second, and stands for the time since the last look.
sccode_mac() {
now=$(date +%s)
cores=$(sysctl -n hw.ncpu)
idle=$(iostat -n 0 -w 1 -c 2 2>/dev/null | tail -n 1 | awk '{ print $3 }')
case $cores$idle in ''|*[!0-9]*) return;; esac
all=$((now * cores * 100))
busy=$((\${busy:-0} + (all - \${was:-$all}) * (100 - idle) / 100))
was=$all
echo "cores $cores"
echo "cpu $busy 0 0 $((all - busy))"
vm_stat | awk -v all="$(sysctl -n hw.memsize)" '/page size of/ { for (i = 1; i < NF; i++) if ($i == "of") page = $(i + 1) } /^(Pages free|File-backed pages|Pages purgeable):/ { left += $3 } END { if (page > 0) printf "MemTotal: %.0f kB\\nMemAvailable: %.0f kB\\n", all / 1024, left * page / 1024 }'
echo "up $((now - $(sysctl -n kern.boottime | sed 's/^[^0-9]*\\([0-9]*\\).*/\\1/')))"
netstat -ibn | awk '$3 ~ /^<Link/ { sub(/[*]$/, "", $1); printf "%s: %s 0 0 0 0 0 0 0 %s 0\\n", $1, $(NF - 4), $(NF - 1) }'
df -kPl 2>/dev/null | grep '^/' | grep -Ev ' /System/Volumes/(VM|Preboot|Update|xarts|iSCPreboot|Hardware)(/|$)' | sed 's# /System/Volumes/Data$# /#'
mount | grep -v ' on / (' | sed -n 's/^.* on \\(\\/.*\\) (.*read-only.*$/ro image \\1/p'
case $1 in *p*)
ps -A -o time= -o rss= -o comm= 2>/dev/null | awk '{ n = split($1, part, ":"); took = 0; for (i = 1; i <= n; i++) took = took * 60 + part[i]; its = $2; $1 = ""; $2 = ""; sub(/^ +/, ""); sub(/.*\\//, ""); cpu[$0] += took * 100; mem[$0] += its * 1024 } END { for (name in cpu) printf "ps %.0f\\t%.0f\\t%s\\n", cpu[name], mem[name], name }'
echo 'page 1';;
esac
case $1 in *o*)
echo listens
sccode_within lsof -nP -iTCP -sTCP:LISTEN -F cn 2>/dev/null | awk '/^c/ { by = substr($0, 2) } /^n/ { print "listen", substr($0, 2), by }'
netstat -anp tcp 2>/dev/null | awk '/ LISTEN/ { print "listen", $4 }';;
esac
}
# Those that are not the system's own. One that ended with a fault has failed when it is one that is to run always.
sccode_mac_services() {
for domain in system "user/$(id -u)" "gui/$(id -u)"; do
those=$(sccode_within launchctl print "$domain" 2>/dev/null) || [ $? -lt 124 ] || return 124
printf '%s\\n' "$those" | awk '/^\\tservices = [{]/ { on = 1; next } on && /^\\t[}]/ { on = 0 } on && NF >= 3 && $3 !~ /^(com[.]apple[.]|application[.]|0x)/ { print $1, $2, $3 }' | while read -r pid is label; do
if [ "$pid" != 0 ]; then echo "svc ok - 1 $label"
else case $is in 0|*[!0-9-]*|-) ;; *) sccode_within launchctl print "$domain/$label" 2>/dev/null | grep -q 'properties = .*keepalive' && echo "svc bad - 1 $label";; esac
fi
done
done
}
sccode_look() {
LC_ALL=C; export LC_ALL
system=$(uname -s 2>/dev/null)
# A shell that another program brought to Windows: what it has under /proc is only a part.
case $system in MINGW*|MSYS*|CYGWIN*) echo "@${mark} windows"; return;; esac
# One that gives no answer is not waited for, where that can be said.
sccode_within() { "$@"; }
if timeout 1 true </dev/null 2>/dev/null; then sccode_within() { timeout 5 "$@"; }
elif perl -e 1 </dev/null 2>/dev/null; then sccode_within() { perl -e 'alarm 5; exec @ARGV' "$@"; }
fi
echo "@${mark} here"
if [ -r ${proc}/stat ] && [ -r ${proc}/meminfo ]; then reads=linux; grep -E '^(NAME|VERSION_ID)=' ${release} 2>/dev/null
elif [ "$system" = Darwin ]; then reads=mac; PATH=$PATH:/usr/local/bin:/opt/homebrew/bin; echo NAME=macOS; echo "VERSION_ID=$(sw_vers -productVersion)"
else reads=; echo "NAME=$system"; echo "VERSION_ID=$(uname -r 2>/dev/null)"; echo unread
fi
echo "ip $SSH_CONNECTION"
echo "@${mark} ready"
while read -r wanted; do
echo "@${mark} begin"
[ -z "$reads" ] || {
sccode_$reads "$wanted"
case $wanted in *s*)
late=; held=
its=$(sccode_\${reads}_services) || [ $? -lt 124 ] || late=1
if command -v docker >/dev/null 2>&1; then held=$(sccode_within docker ps -a --format '{{.Names}}|{{.Status}}' 2>/dev/null) || [ $? -lt 124 ] || late=1; fi
[ -n "$late" ] || printf 'services\\n%s\\ncontainers\\n%s\\n' "$its" "$held";;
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
/** A port a program there takes connections at, by `localhost` too. `by`: which, where the account may see that. */
export interface Listening {
  readonly port: number;
  readonly by?: string;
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
  readonly listens?: readonly Listening[];
  /** Those worth a line, and how many others of the system's own are well. */
  readonly services?: { readonly list: readonly Service[]; readonly others: number };
}

/** What the first line says of it, before any look. */
export interface Greeting {
  readonly system: string;
  /** Its address, as the connection has it. */
  readonly ip?: string;
  /** What reads a command sent there, on Windows: `cmd`, `powershell`. */
  readonly shell?: string;
  /** How it stands cannot be read, though commands run there. `system`: it is none of those known here; `rights`: the account may not, in the words of that system. */
  readonly unread?: { readonly why: 'system' | 'rights'; readonly said: string };
}

/** `Debian GNU/Linux` and `12`: `Debian 12`; `Microsoft Windows Server 2022 Datacenter`: `Windows Server 2022`. */
export function greetingOf(lines: readonly string[]): Greeting {
  const after = (word: string): string | undefined => lines.find((line) => line === word || line.startsWith(`${word} `))?.slice(word.length + 1).trim();
  const said = (name: string): string => /^(["']?)(.*)\1$/.exec(lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1).trim() ?? '')?.[2] ?? '';
  const caption = after('caption')?.replace(/[®™]|\((?:R|TM)\)/gi, '');
  const system = caption === undefined ? `${said('NAME').replace(/\s+(?:GNU\/)?Linux\b/, '')} ${said('VERSION_ID')}`.trim() : (/Windows(?: Server)?(?: (?:Vista|\d[\d.]*)(?: R2)?)?/.exec(caption)?.[0] ?? 'Windows');
  const ip = after('ip')?.split(/\s+/)[2];
  const [shell, unread] = [after('shell'), after('unread')];
  return {
    system: system === '' ? 'Linux' : system,
    ...(ip === undefined || ip === '' ? {} : { ip }),
    ...(shell === undefined || shell === '' ? {} : { shell: shell.replace(/\.exe$/i, '').toLowerCase() }),
    ...(unread === undefined ? {} : { unread: { why: unread === '' ? 'system' : 'rights', said: unread } }),
  };
}

/** Those a system brings along, whatever the server is for: named only when one is not well. */
const SYSTEMS =
  /^(?:systemd-.*|getty@.*|serial-getty@.*|user@.*|user-runtime-dir@.*|dbus(?:-broker)?|crond?|anacron|atd|r?syslog(?:-ng)?|rsyslogd|sshd?|sshd?@.*|polkit|networkd-dispatcher|NetworkManager.*|networking|wpa_supplicant|firewalld|ufw|multipathd|snapd.*|ModemManager|udisks2|upower|unattended-upgrades|accounts-daemon|chronyd?|ntpd?|ntpsec|irqbalance|packagekit|fwupd.*|qemu-guest-agent|open-vm-tools|vmtoolsd|vgauth|cloud-.*|containerd|docker|auditd|tuned|thermald|rtkit-daemon|acpid|smartd|lvm2-.*|mdmonitor|iscsid?|rpcbind|gssproxy|sssd.*|nscd|haveged|rngd|kdump|apport|whoopsie|amazon-ssm-agent|snap\.amazon-ssm-agent.*|google-.*|gce-.*|waagent|walinuxagent|hv-.*|aliyun.*|AssistDaemon|aegis|cloudmonitor|tat_agent|YDService)$/;
/** The same on Windows, of those that are not in its own folder; and those in it that a server is for. */
const WINDOWS_SYSTEMS = /^(?:VMTools|VGAuthService|vm3dservice|VBoxService|QEMU.*|qemu-ga|spice-agent|vdservice|cloudbase-init|AmazonSSMAgent|AWSLiteAgent|Ec2Config|WindowsAzure.*|RdAgent|GCEAgent|google_osconfig_agent|WinDefend|WdNisSvc|MDCoreSvc|webthreatdefsvc|Sense|edgeupdatem?|MicrosoftEdge.*|gupdatem?|Google(?:Update|Chrome).*|sshd|ssh-agent|docker|com\.docker\.service|ClickToRunSvc|AliyunService|AliYunDun.*|CloudMonitor|Tencent.*|YDService)$/i;
const WINDOWS_ROLES = /^(?:W3SVC|FTPSVC|DNS|DHCPServer|NTDS|vmms)$/i;
/** Interfaces that only pass on what another one of the same machine carries. */
const INNER = /^(?:lo|gif|stf|utun|awdl|llw|anpi|ap\d|bridge\d|feth|vmenet|docker\d*|podman|lxc|br-|br\d|vmbr|fw(?:br|ln|pr)|veth|virbr|cni|flannel|cali|tunl|kube|vnet|vxlan|vlan|ifb|dummy|bond|team|tap|tun|wg|tailscale|zt|ppp)|\.\d+$/;

/** The same on Windows, by what an adapter calls itself: that of a guest is a network adapter of its host, not a virtual one. */
const INNER_ADAPTERS = /virtual|multiplexor|loopback|tunnel|\bTAP-|wintun|wireguard|\bVPN\b|npcap|bluetooth|teredo|isatap|6to4/i;

/** Programs a system has of its own, whose ports nobody looks for: the way in that is used already, and Windows' own. */
const SYSTEM_LISTENS = /^(?:sshd.*|systemd.*|launchd|rapportd|ControlCe.*|svchost|lsass|services|wininit|spoolsv)$/i;
const SYSTEM_PORTS: ReadonlySet<number> = new Set([22, 111, 135, 139, 445, 5357, 5985, 47001]);
/** From here on a system gives out ports by itself: one of no known program is none that somebody chose. */
const GIVEN_OUT = 32_768;
/**
 * Said as `listen 0.0.0.0:3000 node`, `listen *.3000` or, as the kernel has it, `listen 0100007F:0BB8`; each may be
 * said more than once. Those that `localhost` does not lead to are left out.
 */
export function listeningIn(lines: readonly string[]): readonly Listening[] {
  const found = new Map<number, string | undefined>();
  for (const line of lines) {
    const [, at, said = ''] = /^listen (\S+)(?: (.*))?$/.exec(line) ?? [];
    const raw = at === undefined ? undefined : /^((?:[0-9A-F]{8}){1,4}):([0-9A-F]{4})$/.exec(at);
    const [, host, port] = raw ?? (at === undefined ? undefined : /^(.*)[.:](\d+)$/.exec(at)) ?? [];
    if (host === undefined || port === undefined) continue;
    const its = raw === null || raw === undefined ? Number(port) : Number.parseInt(port, 16);
    if (!/^(?:\*|0\.0\.0\.0|\[?::\]?|\[?(?:::ffff:)?127\.0\.0\.1\]?|\[?::1\]?|0{8}|0100007F|0{32}|0{24}01000000|0{16}F{4}0{4}0100007F)$/i.test(host) || its === 0) continue;
    // What Windows itself takes in for its web server goes by its own name, which says nothing.
    const by = (said.trim() === 'System' ? '' : said.trim()).replace(/\\x([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
    found.set(its, found.get(its) ?? (by === '' ? undefined : by));
  }
  return [...found]
    .filter(([port, by]) => (by === undefined ? port < GIVEN_OUT : !SYSTEM_LISTENS.test(by)) && !SYSTEM_PORTS.has(port))
    .sort(([a, by], [b, other]) => Number(by === undefined) - Number(other === undefined) || a - b)
    .slice(0, 40)
    .map(([port, by]) => ({ port, ...(by === undefined ? {} : { by }) }));
}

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

/** Those of macOS and Windows, a line for each: `svc ok 3600 1 name`, how it is, for how long, and whether it is not the system's own. */
function namedOf(lines: readonly string[]): { readonly list: readonly Service[]; readonly others: number } {
  const list: Service[] = [];
  let others = 0;
  for (const line of lines) {
    const [, is, up, apart, name] = /^svc (ok|bad) (-|\d+) ([01]) (.+)$/.exec(line) ?? [];
    if (name === undefined) continue;
    if (is === 'ok' && (apart === '0' ? !WINDOWS_ROLES.test(name) : WINDOWS_SYSTEMS.test(name))) others += 1;
    else list.push({ name, kind: 'service', is: is === 'ok' ? 'ok' : 'bad', ...(is === 'ok' && up !== '-' ? { up: Number(up) } : {}) });
  }
  return { list, others };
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
  /** Where what is made whole and only read is mounted: discs, and pictures of a system; on a Mac (`image`) whatever can only be read, which keeps a little room that nothing can take. */
  const images = new Map(
    before.flatMap((line) => {
      const [, kind, where] = /^ro (image|iso9660|udf|squashfs|erofs|cramfs|romfs) (\/.*)$/.exec(line) ?? [];
      return where === undefined ? [] : [[where.replace(/\\([0-7]{3})/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 8))), kind!] as const];
    }),
  );
  const disks = before.flatMap((line) => {
    const [, device, , used, left, , where] = /^(?:root )?(\S.*?)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\/.*)$/.exec(line) ?? [];
    if (device === undefined || /^\/dev\/loop/.test(device) || /^\/(?:boot|snap)\b/.test(where!)) return [];
    return [{ used: kilobytes(used), all: kilobytes(used) + Math.max(0, kilobytes(left)), at: where! }];
  });
  for (const line of before) {
    const [, used, left, where] = /^disk (\d+) (\d+) (.+)$/.exec(line) ?? [];
    if (where !== undefined) disks.push({ used: Number(used), all: Number(used) + Number(left), at: where });
  }
  const asMade = ({ used, all, at: where }: (typeof disks)[number]): boolean => images.get(where) === 'image' || (used === all && images.has(where));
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
  // Where all it has are virtual (a host whose cards belong to its guests' network), those that lead out.
  const adapters = before.flatMap((line) => {
    const [, down, up, leads, name] = /^nic (\d+) (\d+) ([01]) (.*)$/.exec(line) ?? [];
    return name === undefined ? [] : [{ down: Number(down), up: Number(up), leads: leads === '1', own: !INNER_ADAPTERS.test(name) }];
  });
  for (const { down, up } of adapters.some(({ own }) => own) ? adapters.filter(({ own }) => own) : adapters.filter(({ leads }) => leads)) {
    net.down += down;
    net.up += up;
  }
  const page = Number(before.find((line) => line.startsWith('page '))?.slice(5)) || 4096;
  const ps = before.flatMap((line) => {
    const [, cpu, pages, name] = /^ps (\S+)\t(\S+)\t(.*)$/.exec(line) ?? [];
    return name === undefined ? [] : [[name, { ticks: Number(cpu), memory: Number(pages) * page }] as const];
  });
  const told = lines.slice(services + 1, containers === -1 ? undefined : containers);
  // Those of a panel are said a line each, and before the system's own list: what that has of the same names does not hold.
  const [named, listed] = [namedOf(told), unitsOf(told.filter((line) => !line.startsWith('svc ')), up)];
  const units = services === -1 ? undefined : { list: [...named.list, ...listed.list.filter(({ name }) => !named.list.some((one) => one.name === name))], others: named.others + listed.others };
  const held = containers === -1 ? [] : lines.slice(containers + 1).flatMap((line) => (line.includes('|') ? (containerOf(line.slice(0, line.indexOf('|')), line.slice(line.indexOf('|') + 1)) ?? []) : []));
  const rank = { bad: 0, wait: 1, ok: 2 };
  return {
    // Waiting for a disk is not work: it counts as idle, as `top` has it.
    clock: { busy: all - ticks[3]! - (ticks[4] ?? 0), all },
    cores: Number(before.find((line) => line.startsWith('cores '))?.slice(6)) || Math.max(1, processors.length - 1),
    memory: { used: Math.max(0, total - free), all: total },
    disk,
    net,
    up,
    ...(ps.length === 0 ? {} : { programs: new Map(ps) }),
    ...(before.includes('listens') ? { listens: listeningIn(before) } : {}),
    ...(units === undefined ? {} : { services: { list: [...held, ...units.list].sort((a, b) => rank[a.is] - rank[b.is]), others: units.others } }),
  };
}

/**
 * The share of the processors that was at work between two looks; undefined when no time passed, or it was started again
 * meanwhile. Where all and idle time come from two clocks (Windows), one at rest may seem to have done a little less than nothing.
 */
export function busyBetween(before: Look, now: Look): number | undefined {
  const all = now.clock.all - before.clock.all;
  const busy = now.clock.busy - before.clock.busy;
  return all <= 0 || busy < all * -0.02 ? undefined : Math.min(1, Math.max(0, busy / all));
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
