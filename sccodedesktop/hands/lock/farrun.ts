/**
 * What a command of a project on a server does beyond that project. Nothing shuts a command in there, and the machine is
 * mostly one that others depend on: work in the project's folder is the work, and what changes the machine itself (its
 * services, its packages, its containers, files elsewhere) is put to the person first. It goes by the text, like all
 * rules of this kind: a script that does such a thing inside is not seen.
 */

import { posix } from 'node:path';

import { programOf, startedIn } from './danger.ts';
import { looksOnly } from './looks.ts';
import { THEIR_KEYS } from './outward.ts';
import { commandsIn, type Command, type Word } from './reading.ts';
import { holdsKeys, keysNamed, pathOf, type KeysNamed } from './secrets.ts';

export interface FarGround {
  /** The project's folder there, and where the command runs. */
  readonly project: string;
  readonly cwd: string;
  /** The account's own folder there, where it is known. */
  readonly user?: string;
}
interface Mark {
  readonly start: number;
  readonly end: number;
}

/** Programs about the machine itself, whatever is asked of them that does not only look. */
const MACHINE: ReadonlySet<string> = new Set([
  // As someone else.
  'su', 'runuser', 'pkexec', 'visudo',
  // Services, processes, containers.
  'systemctl', 'service', 'initctl', 'rc-service', 'rc-update', 'chkconfig', 'supervisorctl', 'launchctl', 'monit', 'pm2', 'forever', 'kill', 'pkill', 'killall', 'fuser', 'reboot', 'shutdown', 'halt', 'poweroff', 'init', 'telinit',
  'docker', 'docker-compose', 'podman', 'podman-compose', 'nerdctl', 'ctr', 'crictl', 'kubectl', 'helm', 'k3s', 'microk8s', 'minikube', 'lxc', 'virsh',
  'nginx', 'apachectl', 'apache2ctl', 'httpd', 'a2ensite', 'a2dissite', 'a2enmod', 'a2dismod', 'caddy', 'haproxy', 'certbot', 'bt', 'mysqld', 'redis-server', 'mongod', 'pg_ctl', 'pg_ctlcluster',
  // Packages of the system.
  'apt', 'apt-get', 'aptitude', 'dpkg', 'add-apt-repository', 'yum', 'dnf', 'rpm', 'zypper', 'apk', 'pacman', 'snap', 'flatpak', 'brew', 'port', 'softwareupdate', 'installer',
  // What runs by itself, accounts, the network, disks, the kernel.
  'crontab', 'at', 'batch', 'useradd', 'userdel', 'usermod', 'adduser', 'deluser', 'groupadd', 'groupdel', 'passwd', 'chpasswd', 'chsh', 'dscl',
  'iptables', 'ip6tables', 'iptables-restore', 'nft', 'ufw', 'firewall-cmd', 'ip', 'ifconfig', 'route', 'nmcli', 'netplan', 'networksetup', 'pfctl', 'hostnamectl', 'timedatectl', 'localectl', 'sysctl', 'modprobe', 'insmod', 'rmmod', 'setenforce', 'semanage', 'update-alternatives', 'ldconfig',
  'mount', 'umount', 'swapon', 'swapoff', 'mkswap', 'fdisk', 'parted', 'lvextend', 'lvremove', 'lvcreate', 'vgextend', 'resize2fs', 'fsck', 'diskutil',
]);
/** What works on a database: more than one project may keep theirs in it, and nothing brings a changed row back. */
const DATABASE: ReadonlySet<string> = new Set(['mysql', 'mariadb', 'mysqladmin', 'mysqlimport', 'psql', 'pg_restore', 'createdb', 'createuser', 'dropuser', 'mongosh', 'mongo', 'mongorestore', 'redis-cli', 'sqlcmd', 'clickhouse-client', 'cqlsh']);
/** Statements that only ask. */
const ASKS = /^\s*(?:select|show|describe|desc|explain|\\[dl]\S*|info|get|ping|keys|ttl|dbsize)\b/i;
const CHANGES = /;\s*(?!\s*(?:select|show|describe|desc|explain)\b)\S|\binto\s+(?:out|dump)file\b/i;
/** Those that put something where their last word says; of what comes before it they only take. */
const TO_LAST: ReadonlySet<string> = new Set(['cp', 'install', 'ln', 'rsync', 'scp']);
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);
/** Places of no one's: for what lies there for the moment only, and what is no file at all. */
const NO_ONES = /^\/(?:(?:private\/)?(?:tmp|var\/tmp|var\/folders)|dev\/(?:null|stdin|stdout|stderr|fd|shm|tty))(?:\/|$)/;
/** What only takes the files it names into the shell, or says something of them. */
const TAKES_ONLY: ReadonlySet<string> = new Set(['source', '.', 'export', 'local', 'readonly', 'declare', 'set', 'unset', 'echo', 'printf', 'test', '[', '[[', 'for', 'case', 'select', 'exit', 'return', 'wait', 'true', 'false']);
/** What a package manager installs for everyone on the machine. */
const FOR_ALL = /^(?:-g|--global|--location=global)$/;

/** Whether a path there lies in another folder, or is it. */
const isIn = (path: string, folder: string): boolean => path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);

/** The account's own folder where that is not known: in no project all the same, as another's is. */
const SOMEWHERE = '/~';
/** Where a word leads there; undefined when only the shell there knows. */
const pathThere = (word: Pick<Word, 'text' | 'open' | 'tilde'>, cwd: string, user = SOMEWHERE): string | undefined => pathOf(word, cwd, user, true) ?? (word.open ? undefined : `/${word.text}`);

/** Whether a line only looks there, and at no file that holds keys. `through`: it goes through folders, and prints of the files in them what it finds. */
export function looksFar(line: string, ground: FarGround): { readonly through: boolean } | undefined {
  const seen = looksOnly(line, { cwd: '/', dialect: 'posix', user: '/', there: true });
  if (seen === undefined || line.split(/[\s'"=:]+/).some((word) => holdsKeys(`/${word.replace(/[*?[\]]/g, '')}`) || THEIR_KEYS.test(word)) || THEIR_KEYS.test(ground.cwd)) return undefined;
  return { through: seen.unnamed.length > 0 };
}

/** The files holding keys that a command there would print by naming them. */
export const keysFar = (line: string, ground: FarGround): readonly KeysNamed[] => keysNamed(line, { cwd: ground.cwd, dialect: 'posix', user: ground.user ?? SOMEWHERE, there: true });

/** Where a line changes something of the machine beyond the project; none when all it does is work in there. All of a line that cannot be read. */
export function beyondProject(line: string, ground: FarGround): readonly Mark[] {
  const commands = commandsIn(line);
  if (commands === undefined) return [{ start: 0, end: line.length }];
  const found: Mark[] = [];
  const outside = (path: string | undefined): boolean => path !== undefined && !isIn(path, ground.project) && !NO_ONES.test(path);
  const run = (all: readonly Command[], from: string, source: string, range: Mark | undefined, depth: number): void => {
    /** Where it stands, in this line and in each part of it that a shell of its own runs. */
    const stands = new Map<string, string>([['', from]]);
    for (const [at, command] of all.entries()) {
      const key = command.within.join('.');
      if (!stands.has(key)) stands.set(key, stands.get(command.within.slice(0, -1).join('.')) ?? from);
      const cwd = stands.get(key)!;
      const words = startedIn(command.words);
      const mark = range ?? { start: command.start, end: command.end };
      if (command.words.some(({ text }, n) => /^(?:sudo|doas)$/.test(programOf(text)) && command.words.slice(0, n).every((word) => /^\w+=/.test(word.text) || /^(?:env|nohup|time|nice|command|exec)$/.test(word.text)))) {
        // Asked with the keeper's rights, and only to look.
        if (looksFar(source.slice(command.start, command.end), { ...ground, cwd }) === undefined) found.push(mark);
        continue;
      }
      const written = writesTo(source.slice(0, all[at + 1]?.start), command, cwd, ground.user);
      if (written.some(outside)) found.push(mark);
      const [head, ...rest] = words;
      if (head === undefined) continue;
      const program = programOf(head.text);
      if (program === 'cd' || program === 'pushd') {
        const to = rest.find(({ text }) => !text.startsWith('-') || text === '-');
        stands.set(key, (to === undefined ? pathThere({ text: '~', open: false, tilde: true }, cwd, ground.user) : pathThere(to, cwd, ground.user)) ?? cwd);
        continue;
      }
      if (SHELLS.has(program) || program === 'eval') {
        const given = program === 'eval' ? rest : rest.slice(rest.findIndex(({ text }) => /^-[a-z]*c$/.test(text)) + 1).slice(0, 1);
        const says = program === 'eval' || rest.some(({ text }) => /^-[a-z]*c$/.test(text));
        const text = says ? (given.some(({ open }) => open) ? undefined : given.map(({ text: its }) => its).join(' ')) : command.input;
        const inner = text === undefined ? undefined : commandsIn(text);
        if (inner !== undefined && depth < 3) {
          run(inner, cwd, text!, mark, depth + 1);
          continue;
        }
        // What a pipe hands it is not known: a script fetched from somewhere, mostly.
        if (says || (all[at - 1]?.then === '|' && (rest.every(({ text }) => text.startsWith('-')) || rest.some(({ text }) => text === '-s')))) {
          found.push(mark);
          continue;
        }
      }
      if (looksFar(source.slice(command.start, command.end), { ...ground, cwd }) !== undefined) continue;
      if (TAKES_ONLY.has(program)) continue;
      const texts = rest.map(({ text }) => text);
      if (MACHINE.has(program) || program.startsWith('mkfs') || programs(program, texts, source) || (DATABASE.has(program) && !onlyAsks(program, texts, command.input))) {
        found.push(mark);
        continue;
      }
      const operands = rest.filter(({ text, bare }) => !(bare && text.startsWith('-')) && (!/^\w+:\/\//.test(text)));
      const into = TO_LAST.has(program) ? rest.flatMap((word, n) => (word.text === '-t' || word.text === '--target-directory' ? (rest[n + 1] ?? []) : word.text.startsWith('--target-directory=') ? { ...word, text: word.text.slice(19) } : [])) : [];
      const named = into.length > 0 ? into : TO_LAST.has(program) ? operands.slice(-1) : operands;
      // Where nothing is named, it works where it stands.
      if (outside(cwd) || named.some((word) => /^(?:\/|\.\.(?:\/|$))|\/\.\.(?:\/|$)/.test(word.text) || word.tilde ? outside(pathThere(word, cwd, ground.user)) : false)) found.push(mark);
    }
  };
  run(commands, ground.cwd, line, undefined, 0);
  return found.filter((one, n) => found.findIndex(({ start, end }) => start === one.start && end === one.end) === n);
}

const onlyAsks = (program: string, texts: readonly string[], input: string | undefined): boolean => {
  // `redis-cli -n 1 get x`: the statement is what stands after its options.
  const from = texts.findIndex((text, at) => !text.startsWith('-') && !/^-(?:h|p|s|a|u|n|r|i|d|x)$|^--(?:user|pass)$/.test(texts[at - 1] ?? ''));
  if (program === 'redis-cli') return from >= 0 && ASKS.test(texts.slice(from).join(' '));
  const said = [...texts.filter((text, at) => !text.startsWith('-') && /^-(?:e|c|Q|q)$|^--(?:execute|command|query|eval)$/.test(texts[at - 1] ?? '')), ...texts.flatMap((text) => /^--(?:execute|command|query)=(.*)$/s.exec(text)?.[1] ?? []), ...(input === undefined ? [] : [input])];
  return said.length > 0 && said.every((one) => ASKS.test(one) && !CHANGES.test(one));
};
/** Package managers of a language, where they install for the whole machine. */
function programs(program: string, texts: readonly string[], line: string): boolean {
  if (['npm', 'pnpm', 'bun', 'yarn'].includes(program)) return texts.some((text) => FOR_ALL.test(text)) || (program === 'yarn' && texts[0] === 'global');
  const pip = /^pip[\d.]*$/.test(program) ? texts : /^python[\d.]*$/.test(program) && texts[0] === '-m' && /^pip$/.test(texts[1] ?? '') ? texts.slice(2) : undefined;
  if (pip !== undefined) return /^(?:install|uninstall)$/.test(pip[0] ?? '') && !/(?:^|[/\s.])(?:\.?venv|env)\/bin\/|\bactivate\b/.test(line);
  return program === 'gem' && texts[0] === 'install';
}

/** The files a command's output goes to: they stand between its words and after them, up to where `source` ends. */
function writesTo(source: string, { words, start, input }: Command, cwd: string, user: string | undefined): readonly string[] {
  let between = '';
  let from = start;
  for (const word of words) {
    between += `${source.slice(from, word.start)} `;
    from = word.end;
  }
  between += source.slice(from);
  // What a here-document holds is text.
  if (input !== undefined) between = between.replace(input, '');
  return [...between.matchAll(/(?:\d|&)?>>?[|]?\s*(?:'([^']*)'|"([^"$`]*)"|([^\s;&|<>()'"$`]+))/g)].flatMap(([, single, double, bare]) => {
    const text = single ?? double ?? bare!;
    return pathThere({ text, open: false, tilde: bare?.startsWith('~') === true }, cwd, user) ?? [];
  });
}
