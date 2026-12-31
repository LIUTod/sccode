/**
 * Commands that only look: listing, reading, searching, comparing, asking git what it knows. Each is known with the
 * options it may have, and one that is not listed is not vouched for: a new option of a program may write or run
 * something. The line itself must be nothing but such commands, joined (`plainly`).
 *
 * What is vouched for runs without asking where everything else is asked about, and then in a table of its own: nothing
 * of the person's can be written and the network cannot be reached (`places.ts`, `looking`). So what is missed here —
 * a program the repository's own settings name, say — can still change nothing and tell no one.
 */

import { dirname } from 'node:path';

import { plainly, type Command, type Dialect, type Word } from './reading.ts';
import { pathOf, PRINTS } from './secrets.ts';

export interface Looks {
  /** Folders whose files it may print without naming them: one searched through, or one a pattern stands in. */
  readonly unnamed: readonly string[];
}

interface Program {
  /** Options it may have, each written whole; none when absent. */
  readonly flags?: RegExp;
  /** Options that take the next word. */
  readonly takes?: RegExp;
  /** How many words come before its files, where `PRINTS` does not say it (a pattern, a script); an option matched by `said` says it instead. */
  readonly words?: number;
  readonly said?: RegExp;
  /** It goes through the folders it is given with these options; `always`, and through this one when it is given none. */
  readonly through?: RegExp | 'always';
  /** The most files it is given. */
  readonly most?: number;
  /** What else must hold of its words, all of them without the program. */
  readonly only?: (words: readonly Word[]) => boolean;
}

const COUNT = String.raw`[+-]?\d+[bkKmMG]?`;
const GREP: Program = {
  flags: /^-(?:[EFPGiovwcnxhHlLqsrRIabyTUZz]+\d*|[ABCm]\d+|\d+)$|^--(?:extended-regexp|fixed-strings|perl-regexp|basic-regexp|ignore-case|no-ignore-case|invert-match|word-regexp|line-regexp|count|colou?r(?:=\w+)?|files-with-matches|files-without-match|only-matching|quiet|silent|no-messages|line-number|with-filename|no-filename|null|text|recursive|dereference-recursive|(?:include|exclude|exclude-dir|max-count|context|after-context|before-context|binary-files|regexp)=.*)$/,
  takes: /^(?:-[ABCme]|-[nirwlE]+e|--(?:include|exclude|exclude-dir|max-count|context|after-context|before-context|regexp))$/,
  said: /^-[nirwlE]*e$|^--regexp/,
  through: /^-[A-Za-z]*[rR]|^--(?:dereference-)?recursive$/,
};
/** `find`'s tests and what it prints them with; not what runs, deletes or writes. */
const FIND_ALONE = /^(?:-[HLPEX]|!|-not|-a|-and|-o|-or|\(|\)|-print0?|-prune|-empty|-depth|-daystart|-mount|-xdev|-ls|-true|-false|-quit|-readable|-writable|-executable|-nouser|-nogroup)$/;
const FIND_TAKES = /^-(?:i?name|i?path|i?wholename|i?regex|regextype|i?lname|type|xtype|maxdepth|mindepth|size|[acm]?newer|newer[aBcmt]{2}|[acm]time|[acm]min|perm|user|group|uid|gid|links|inum|samefile|fstype|printf)$/;
/** One of sed's commands that only prints or changes what passes: lines printed or left out, words put in place of others. */
const SED = String.raw`(?:\d+|\$|\/(?:[^\/\\\n]|\\.)+\/)?(?:,(?:\d+|\$|\/(?:[^\/\\\n]|\\.)+\/))?!?(?:[pdq=]|s([\/|,#:@])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpIi\d]*)`;
const sedOnly = (script: string): boolean => {
  // Several are told apart by their semicolons; one inside a pattern makes a piece that is none of these.
  const pieces = script.split(';').map((piece) => piece.trim()).filter((piece) => piece !== '');
  return pieces.length > 0 && pieces.every((piece) => new RegExp(`^${SED}$`).test(piece));
};
const texts = (words: readonly Word[]): readonly string[] => words.map(({ text }) => text);

const PROGRAMS: Readonly<Record<string, Program>> = {
  ls: { flags: /^-[A-Za-z0-9@%,]+$|^--(?:all|almost-all|human-readable|recursive|reverse|size|inode|directory|full-time|group-directories-first|(?:color|colour|sort|time|format|time-style|ignore|hide)(?:=.*)?)$/ },
  pwd: { flags: /^-[LP]$/, most: 0 },
  whoami: { most: 0 },
  id: { flags: /^-[ugGnr]+$/ },
  groups: {},
  uname: { flags: /^-[amnprsvo]+$/, most: 0 },
  arch: { most: 0 },
  hostname: { flags: /^-[sf]$/, most: 0 },
  uptime: { most: 0 },
  nproc: { most: 0 },
  sw_vers: { flags: /^-?-\w+$/, most: 0 },
  date: { flags: /^(?:-u|--utc|-I\w*|--iso-8601(?:=\w+)?|-R)$/, only: (words) => texts(words).every((text) => text.startsWith('+') || text.startsWith('-')) },
  sleep: { only: (words) => words.length === 1 && /^\d*\.?\d+[smh]?$/.test(words[0]!.text) },
  true: {},
  false: {},
  echo: { flags: /^-[neE]+$/ },
  printf: { only: ([first]) => first !== undefined && !first.text.startsWith('-') },
  test: { flags: /^-(?:\w|eq|ne|lt|le|gt|ge|nt|ot|ef)$/ },
  '[': { flags: /^-(?:\w|eq|ne|lt|le|gt|ge|nt|ot|ef)$/, only: (words) => words.at(-1)?.text === ']' },
  which: { flags: /^-[as]+$/ },
  type: { flags: /^-[apt]+$/ },
  command: { flags: /^-[vV]$/, only: (words) => words.length === 2 && /^-[vV]$/.test(words[0]!.text) },
  basename: { flags: /^-a$/, takes: /^-s$/ },
  dirname: {},
  realpath: { flags: /^-[emsqz]+$/ },
  readlink: { flags: /^-[fennmqsvz]+$/ },
  stat: { flags: /^-[LFlnqrsxt]+$|^--(?:format|printf|dereference|terse)(?:=.*)?$/, takes: /^-[fct]$/ },
  file: { flags: /^-[bhiILkNrsz0]+$|^--(?:brief|mime(?:-type|-encoding)?|dereference)$/ },
  du: { flags: /^-(?:[acghHkLlmnPrsxh]+|[dI]\d+|\d+)$|^--(?:max-depth|exclude|apparent-size|human-readable|summarize|total|threshold)(?:=.*)?$/, takes: /^-[dIt]$/ },
  df: { flags: /^-[abgHhiklmnPT]+$/ },
  tree: { flags: /^-(?:[adfiphugsDFrtCnNQlxAS]+|-(?:dirsfirst|noreport|gitignore|prune|du|charset=.*|filelimit=\d+))$/, takes: /^-[LIP]$/ },
  cat: { flags: /^-[beEnstTuvA]+$/ },
  head: { flags: new RegExp(`^-(?:\\d+|[nc]${COUNT}|[qv]+)$|^--(?:lines|bytes)=${COUNT}$`), takes: /^-[nc]$/ },
  tail: { flags: new RegExp(`^-(?:\\d+|[nc]${COUNT}|[qvr]+)$|^--(?:lines|bytes)=${COUNT}$`), takes: /^-[nc]$/, only: (words) => !words.some(({ text }) => /^\+\d+f$/.test(text)) },
  wc: { flags: /^-[clmLw]+$/ },
  nl: { flags: /^-[bhfnpsvwid]\w*$/ },
  tac: {},
  rev: {},
  cut: { flags: /^-(?:[bcdf].+|[ns]+)$|^--(?:fields|delimiter|characters|bytes|output-delimiter)=.*$|^--(?:complement|only-delimited)$/, takes: /^-[bcdf]$/ },
  sort: { flags: /^-(?:[bdfghiMnrRsuVz]+|k[\d.,]+[bdfginrM]*|t.)$|^--(?:numeric-sort|reverse|unique|human-numeric-sort|version-sort|ignore-case|stable|(?:key|field-separator)=.*)$/, takes: /^-[kt]$/ },
  // A second file is what it writes.
  uniq: { flags: /^-(?:[cdDiuz]+|[fsw]\d+)$|^--(?:count|repeated|unique|ignore-case)$/, takes: /^-[fsw]$/, most: 1 },
  tr: { flags: /^-[cCdst]+$/, words: 2, most: 0 },
  column: { flags: /^-[txn]+$/, takes: /^-[cs]$/ },
  paste: { flags: /^-(?:s|d.+)$/, takes: /^-d$/ },
  fold: { flags: /^-(?:[bs]+|w\d+)$/, takes: /^-w$/ },
  comm: { flags: /^-[123i]+$/ },
  cmp: { flags: /^-[bls]+$/ },
  diff: { flags: /^-(?:[abBcdeEinNpqrstuwy]+|[UC]\d+)$|^--(?:brief|unified|context|side-by-side|suppress-common-lines|ignore-all-space|ignore-space-change|ignore-blank-lines|recursive|strip-trailing-cr|(?:colou?r|unified|context|exclude|width)=.*)$/, takes: /^-[UCxW]$/, through: /^-[A-Za-z]*r|^--recursive$/ },
  strings: { flags: /^-(?:a|\d+)$/, takes: /^-n$/ },
  hexdump: { flags: /^-[bcCdovx]+$/, takes: /^-[ns]$/ },
  xxd: { flags: /^-(?:[bcegpiu]+|[lsc]\d+)$/, takes: /^-[lsc]$/, most: 1 },
  od: { flags: /^-(?:[abcdosxv]+|[AtNj]\w+)$/, takes: /^-[AtNj]$/ },
  sha256sum: { flags: /^-[bt]$/ },
  shasum: { flags: /^-[bt]$/, takes: /^-a$/ },
  md5: { flags: /^-[qr]$/ },
  md5sum: { flags: /^-[bt]$/ },
  grep: GREP,
  egrep: GREP,
  fgrep: GREP,
  rg: {
    flags: /^-(?:[nNisSwxvclFHhIopPUuq0a.]+|[ABCmMdj]\d+|[tTg].+)$|^--(?:files|hidden|no-ignore(?:-\w+)?|no-heading|heading|line-number|no-line-number|column|ignore-case|smart-case|case-sensitive|word-regexp|line-regexp|invert-match|count|count-matches|files-with-matches|files-without-match|fixed-strings|pcre2|multiline|multiline-dotall|only-matching|json|stats|trim|vimgrep|with-filename|no-filename|no-messages|no-config|type-list|null|text|quiet|(?:colou?r|colors|glob|iglob|type|type-not|max-count|max-depth|max-columns|max-filesize|context|after-context|before-context|sort|sortr|threads|regexp|replace|encoding|engine|path-separator)=.*)$/,
    takes: /^(?:-[ABCmMdjtTger]|--(?:glob|iglob|type|type-not|max-count|max-depth|max-columns|max-filesize|context|after-context|before-context|sort|sortr|colou?r|colors|threads|regexp|replace|encoding))$/,
    said: /^(?:-e|--regexp(?:=.*)?|--files|--type-list)$/,
      through: 'always',
  },
  sed: {
    flags: /^-[nErsuz]+$|^--(?:quiet|silent|regexp-extended)$/,
    takes: /^-(?:[nE]*e)$/,
    said: /^-[nE]*e$/,
      // Every script it is given: the one before its files, or those after `-e`.
    only: (words) => {
      const scripts = words.flatMap(({ text }, at) => (/^-[nE]*e$/.test(text) ? [words[at + 1]?.text ?? ''] : []));
      const first = words.find(({ text }) => !text.startsWith('-'))?.text;
      return (scripts.length > 0 ? scripts : first === undefined ? [] : [first]).every(sedOnly) && (scripts.length > 0 || first !== undefined);
    },
  },
  jq: {
    flags: /^-[aceCjMnrRsS]+$|^--(?:raw-output|raw-input|compact-output|slurp|null-input|exit-status|sort-keys|tab|join-output|(?:indent)=\d+)$/,
      // What is in the environment holds keys; a module is code from elsewhere.
    only: (words) => !words.some(({ text }) => /\benv\b|\$ENV|\$__|\b(?:import|include|input_filename|debug|stderr)\b/.test(text)),
  },
  find: {
    flags: FIND_ALONE,
    takes: FIND_TAKES,
  },
  fd: { flags: /^-(?:[HIusgFalLpi0]+|[dteEcS].+)$|^--(?:hidden|no-ignore|glob|fixed-strings|absolute-path|full-path|(?:type|extension|exclude|max-depth|colou?r|size|changed-within|changed-before)=.*)$/, takes: /^(?:-[dteEcS]|--(?:type|extension|exclude|max-depth|size|changed-within|changed-before))$/ },
};

/** The words that are no options, nor the value of one that takes it. */
const said = (words: readonly Word[], takes: RegExp): readonly string[] => words.flatMap(({ text }, at) => (text.startsWith('-') || takes.test(words[at - 1]?.text ?? '') ? [] : [text]));
const UNIT_TAKES = /^(?:-[unptoSUgN]|--(?:unit|lines|property|type|state|output|since|until|priority|identifier|grep|boot))$/;
const DOCKER_TAKES = /^(?:-n|-f|--(?:tail|since|until|filter|format))$/;
/**
 * What tells how a server stands: its programs, services, containers, connections. Only looked at on another machine
 * (`there`), where no sandbox stands behind it: none of these has an option here that changes something, and none that
 * prints what a program was started with (its environment holds keys).
 */
const THERE: Readonly<Record<string, Program>> = {
  // `e` without a dash shows each program's environment.
  ps: { flags: /^-[AaCcdefFHjlLmMNopTtuUwxyZ]+$|^--(?:sort|no-headers|forest|width|cols|columns|headers)(?:=.*)?$/, takes: /^(?:-[optuCUG]|-[AaefFl]+o|--sort)$/, only: (words) => !said(words, /^(?:-[optuCUG]|-[AaefFl]+o|--sort)$/).some((word) => /^[a-z]*e/i.test(word) || !/^[a-z]+$|^\d+$/.test(word)) },
  pgrep: { flags: /^-[aflnouvxcitP]+$/ },
  free: { flags: /^-[bkmghtwl]+$|^--(?:human|mega|giga|si|total|wide)$/, most: 0 },
  top: { flags: /^-(?:[bcHin]+\d*|o\S+|w\d*)$/, takes: /^-(?:[bcHi]*n|o|w|p|u)$/, only: (words) => words.some(({ text }) => /^-\w*b/.test(text)) },
  vmstat: { flags: /^-[adfmnstwSM]+$/ },
  iostat: { flags: /^-[cdhkmNptxyz]+$/ },
  mpstat: { flags: /^-[AuPI]+$/, takes: /^-[PI]$/ },
  lscpu: { most: 0 },
  lsblk: { flags: /^-[abdfilmnprStz]+$/, takes: /^-o$/ },
  who: { flags: /^-[abdHlmpqrstTuw]+$/, most: 0 },
  w: { flags: /^-[hsfoi]+$/, most: 0 },
  last: { flags: /^-(?:[adFiRwx]+|n?\d+)$/, takes: /^-n$/ },
  ss: { flags: /^-[Haneomp460tuxlisrWOT]+$/, only: (words) => !words.some(({ text }) => /^-\w*K|^--kill/.test(text)) },
  netstat: { flags: /^-[aeglnoprstuWx46]+$/, most: 0 },
  ip: { flags: /^-(?:[46brhcdosa]+|br|brief|color|json|j)$/, only: (words) => said(words, /^$/).every((word, at) => (at === 0 ? /^(?:a|addr|address|r|route|l|link|n|neigh)$/.test(word) : /^(?:show|list|ls|dev|up|[\w.:@-]+)$/.test(word) && !/^(?:add|del|delete|set|change|replace|append|flush|save|restore|get)$/.test(word))) },
  dmesg: { flags: /^-[HkLPrTtwxu]+$|^--(?:human|kernel|ctime|decode|notime|follow|level=.*|since.*)$/, takes: /^-l$/, most: 0 },
  timedatectl: { only: (words) => words.length === 0 || (words.length === 1 && words[0]!.text === 'status') },
  crontab: { flags: /^-l$/, only: ([first, ...more]) => first?.text === '-l' && more.length === 0 },
  systemctl: {
    flags: /^-(?:[alq]+|n\d+)$|^--(?:no-pager|all|full|plain|no-legend|quiet|failed|user|system|value|(?:lines|property|type|state|output|sort)=.*)$/,
    takes: UNIT_TAKES,
    only: (words) => {
      const [does, ...units] = said(words, UNIT_TAKES);
      // Every property of one together has its environment in it.
      if (does === 'show') return units.length > 0 && words.some(({ text }) => /^(?:-p|--property(?:=.*)?)$/.test(text)) && !words.some(({ text }) => /environ|exec/i.test(text));
      return does === undefined ? words.some(({ text }) => text === '--failed') : /^(?:status|is-active|is-enabled|is-failed|is-system-running|list-units|list-unit-files|list-timers|list-sockets|list-jobs|list-dependencies)$/.test(does);
    },
  },
  journalctl: { flags: /^-(?:[aefklmqrx]+|n\d+|p\w+|b(?:-?\d+)?|u\S+)$|^--(?:no-pager|no-hostname|catalog|utc|reverse|follow|dmesg|pager-end|all|quiet|disk-usage|list-boots|user|system|(?:unit|lines|since|until|priority|output|identifier|grep|boot)(?:=.*)?)$/, takes: UNIT_TAKES, only: (words) => said(words, UNIT_TAKES).every((word) => /^_?[A-Z_]+=/.test(word)) },
  docker: {
    flags: /^-(?:[aqlstf]+|n\d+)$|^--(?:all|quiet|latest|size|no-trunc|no-stream|timestamps|follow|services|(?:tail|since|until|filter|format)=.*)$/,
    takes: DOCKER_TAKES,
    only: (words) => {
      const [first, ...more] = said(words, DOCKER_TAKES);
      const [does, ...its] = first === 'compose' || first === 'container' ? more : [first, ...more];
      if (first === 'compose' || first === 'container') return /^(?:ps|ls|logs|top|images|version)$/.test(does ?? '');
      return /^(?:ps|logs|stats|top|images|version|info|port|diff|df)$/.test(does ?? '') || (/^(?:image|network|volume)$/.test(does ?? '') && its[0] === 'ls') || (does === 'system' && its[0] === 'df');
    },
  },
};

/** Programs about the machine itself, whatever is asked of them that does not only look. */
export const MACHINE: ReadonlySet<string> = new Set([
  // As someone else.
  'su', 'runuser', 'pkexec', 'visudo',
  // Services, processes, containers.
  'systemctl', 'service', 'invoke-rc.d', 'update-rc.d', 'initctl', 'rc-service', 'rc-update', 'chkconfig', 'supervisorctl', 'launchctl', 'monit', 'pm2', 'forever', 'kill', 'pkill', 'killall', 'fuser', 'reboot', 'shutdown', 'halt', 'poweroff', 'init', 'telinit',
  'docker', 'docker-compose', 'podman', 'podman-compose', 'nerdctl', 'ctr', 'crictl', 'kubectl', 'helm', 'k3s', 'microk8s', 'minikube', 'lxc', 'virsh',
  'nginx', 'apachectl', 'apache2ctl', 'httpd', 'a2ensite', 'a2dissite', 'a2enmod', 'a2dismod', 'phpenmod', 'phpdismod', 'caddy', 'haproxy', 'certbot', 'bt', 'mysqld', 'redis-server', 'rabbitmqctl', 'mongod', 'pg_ctl', 'pg_ctlcluster',
  // Packages of the system.
  'apt', 'apt-get', 'aptitude', 'dpkg', 'add-apt-repository', 'yum', 'dnf', 'rpm', 'zypper', 'apk', 'pacman', 'snap', 'flatpak', 'brew', 'port', 'softwareupdate', 'installer',
  // What runs by itself, accounts, the network, disks, the kernel.
  'crontab', 'at', 'batch', 'useradd', 'userdel', 'usermod', 'adduser', 'deluser', 'groupadd', 'groupdel', 'passwd', 'gpasswd', 'chpasswd', 'chsh', 'dscl',
  'iptables', 'ip6tables', 'iptables-restore', 'nft', 'ufw', 'firewall-cmd', 'ip', 'ifconfig', 'route', 'nmcli', 'netplan', 'networksetup', 'pfctl', 'hostnamectl', 'timedatectl', 'localectl', 'sysctl', 'modprobe', 'insmod', 'rmmod', 'setenforce', 'semanage', 'update-alternatives', 'ldconfig',
  'mount', 'umount', 'swapon', 'swapoff', 'mkswap', 'fdisk', 'parted', 'lvextend', 'lvremove', 'lvcreate', 'vgextend', 'resize2fs', 'fsck', 'diskutil',
]);
/** What works on a database: more than one project may keep theirs in it, and nothing brings a changed row back. */
export const DATABASE: ReadonlySet<string> = new Set(['mysql', 'mariadb', 'mysqladmin', 'mysqlimport', 'psql', 'pg_restore', 'createdb', 'createuser', 'dropuser', 'mongosh', 'mongo', 'mongorestore', 'redis-cli', 'sqlcmd', 'clickhouse-client', 'cqlsh']);
/** No option of a program takes the next word. */
const NONE = /(?!)/;
const INSPECT_TAKES = /^(?:-n|-f|--(?:tail|since|until|filter|format|type))$/;
const COMPOSE_TAKES = /^(?:-[fpn]|--(?:tail|since|until|file|project-name))$/;
const HELM_TAKES = /^(?:-[nofl]|--(?:namespace|output|kube-context|kubeconfig|filter|selector|max|offset|version|repo|revision))$/;
const ADMIN_TAKES = /^(?:-[huPSic]|--(?:host|user|port|socket|sleep|count))$/;
const KUBECTL_TAKES = /^(?:-[noclL]|--(?:namespace|context|output|selector|field-selector|sort-by|tail|since|container|label-columns))$/;
/** Options that make the log of the machine smaller, or write beside it. */
export const KEEPS_LOG = /^--(?:vacuum-\w+|rotate|flush|sync|(?:smart-)?relinquish-var|setup-keys|update-catalog|cursor-file)(?:=.*)?$/;
/** What stands in a command for what only the shell there knows. */
export const UNTOLD = '\uFFFD';
/**
 * More of that on the server the project itself lies on, where these are part of the work on it: what a program says of
 * itself, of its settings and of its log.
 */
const ON_ITS_SERVER: Readonly<Record<string, Program>> = {
  tail: { flags: new RegExp(`^-(?:\\d*[fFqvr]*|[fFqvr]*[nc]${COUNT}[fF]?)$|^--(?:follow(?:=\\w+)?|retry|quiet|silent|verbose|(?:lines|bytes|pid|sleep-interval)=${COUNT})$`), takes: /^-(?:[fFqvr]*[nc]|s)$/ },
  // `+!…` and the like are things to do once it is open.
  less: { flags: /^-[aeEfFgGiImMnNqQrRsSuUwWX]+$/, only: (words) => words.every(({ text }) => !text.startsWith('+') || /^\+\d*[gGF]?$/.test(text)) },
  more: { flags: /^-(?:[cdeflpsu]+|\d+)$/, only: (words) => words.every(({ text }) => !text.startsWith('+') || /^\+\d+$/.test(text)) },
  zcat: { flags: /^-[qv]+$/ },
  zgrep: { ...GREP, words: 1 },
  // Its program written there, and nothing in it that starts another, writes, or reads what is not named.
  awk: { flags: /^-(?:F.+|v.+)$/, takes: /^-[Fv]$/, only: (words) => said(words, /^-[Fv]$/).slice(0, 1).some((text) => !/system|getline|ENVIRON|close\s*\(|[|>@]/.test(text) && !text.includes(UNTOLD)) },
  nginx: { flags: /^-[qtTvV]+$/, takes: /^-[cp]$/, most: 0, only: (words) => words.some(({ text }) => /^-q?[tTvV]/.test(text)) },
  ...Object.fromEntries(['apachectl', 'apache2ctl', 'httpd'].map((program): [string, Program] => [program, { flags: /^-[tSvVlLM]$/, only: (words) => words.length === 1 && /^(?:-|configtest$)/.test(words[0]!.text) }])),
  pm2: { flags: /^--(?:nostream|raw|err|out|json|timestamp|lines=\d+)$/, takes: /^--lines$/, only: (words) => /^(?:list|ls|status|show|describe|jlist|prettylist|logs)$/.test(said(words, /^--lines$/)[0] ?? '') },
  supervisorctl: { takes: /^-c$/, only: (words) => said(words, /^-c$/)[0] === 'status' },
  rabbitmqctl: { flags: /^-(?:[qs]|-(?:quiet|silent|longnames|no-table-headers|(?:node|timeout|vhost|formatter)=.*))$/, takes: /^(?:-[nptN]|--(?:node|timeout|vhost|formatter))$/, only: (words) => /^(?:list_\w+|status|cluster_status|version)$/.test(said(words, /^(?:-[nptN]|--(?:node|timeout|vhost|formatter))$/)[0] ?? '') },
  crontab: { flags: /^-l$/, takes: /^-u$/, most: 0, only: (words) => words.some(({ text }) => text === '-l') },
  lsof: { flags: /^-[A-CE-Za-z]/ },
  blkid: { flags: /^-[kpiLUos]+$/, takes: /^-[osLUt]$/ },
  dmidecode: { flags: /^(?:-[qtsu]|--(?:quiet|type=.*|string=.*))$/, takes: /^(?:-[ts]|--(?:type|string))$/, most: 0 },
  lshw: { flags: /^-(?:short|json|html|xml|businfo|sanitize|numeric|quiet|notime)$/, takes: /^-(?:[Cc]|class)$/, most: 0 },
  swapon: { flags: /^(?:-s|--(?:summary|show(?:=.*)?|noheadings|raw|bytes))$/, most: 0, only: (words) => words.some(({ text }) => /^(?:-s|--(?:summary|show(?:=.*)?))$/.test(text)) },
  localectl: { flags: /^--no-pager$/, only: (words) => /^(?:status|list-locales|list-keymaps)?$/.test(said(words, NONE).join(' ')) },
  helm: { flags: /^-/, takes: HELM_TAKES, only: (words) => /^(?:list|ls|status|history|version|search|show)$/.test(said(words, HELM_TAKES)[0] ?? '') },
  mysqladmin: { flags: /^-(?:[huPS].+|p.*|[vfsrE]+|-(?:verbose|force|silent|relative|vertical|(?:host|user|password|port|socket|protocol|defaults-(?:extra-)?file)(?:=.*)?))$/, takes: ADMIN_TAKES, only: (words) => ((its) => its.length > 0 && its.every((word) => /^(?:status|extended-status|ping|processlist|version|variables)$/.test(word)))(said(words, ADMIN_TAKES)) },
  ufw: { only: ([does, ...more]) => does?.text === 'status' && more.every(({ text }) => /^(?:verbose|numbered)$/.test(text)) },
  ...Object.fromEntries(['iptables', 'ip6tables'].map((program): [string, Program] => [program, { flags: /^(?:-[LSnvx]+|--(?:list|list-rules|numeric|verbose|exact|line-numbers))$/, takes: /^(?:-t|--table)$/, only: (words) => words.some(({ text }) => /^(?:-[nvx]*[LS]|--list)/.test(text)) }])),
  // Its words may be cut short (`ip r a` adds one): only what is written out is known.
  ip: { ...THERE['ip']!, only: (words) => {
    const [what, does] = said(words, NONE);
    return does === undefined ? /^[a-z]+$/.test(what ?? '') : /^(?:a|addr|address|r|route|l|link|n|neigh|rule)$/.test(what!) && /^(?:show|list|ls|dev)$/.test(does);
  } },
  ifconfig: { flags: /^-[aslv]$/, most: 1, only: (words) => !words.some(({ text }) => /^(?:up|down)$/.test(text)) },
  mount: { most: 0 },
  sysctl: { flags: /^-(?:[aAbeNnqX]+|-(?:all|names|values|ignore|binary|deprecated))$/, only: (words) => words.length > 0 && !words.some(({ text }) => text.includes('=') || text.includes(UNTOLD)) },
  hostnamectl: { only: (words) => words.length === 0 || (words.length === 1 && words[0]!.text === 'status') },
  // A secret of a cluster is printed whole.
  kubectl: {
    flags: /^-(?:[Awp]|[fw]|n.+|o.+|l.+|-(?:all-namespaces|watch|no-headers|show-labels|follow|previous|timestamps|all-containers|prefix|client|containers|(?:namespace|context|output|selector|field-selector|sort-by|tail|since|container|label-columns|request-timeout)=.*))$/,
    takes: KUBECTL_TAKES,
    only: (words) => {
      const [does, ...its] = said(words, KUBECTL_TAKES);
      if (does === 'get' || does === 'describe') return its.length > 0 && !words.some(({ text }) => text === '-f') && !its.some((text) => /(?:^|[,/])secrets?(?:$|[,/.])/i.test(text) || text.includes(UNTOLD));
      if (does === 'config') return /^(?:current-context|get-contexts|get-clusters)$/.test(its[0] ?? '');
      return /^(?:logs|top|version|api-resources)$/.test(does ?? '') || (does === 'cluster-info' && its.length === 0);
    },
  },
  ...Object.fromEntries(['docker', 'podman', 'nerdctl'].map((program): [string, Program] => [program, { ...THERE['docker']!, takes: INSPECT_TAKES, only: (words) => {
    const [first, second] = said(words, INSPECT_TAKES);
    return first === 'inspect' || (/^(?:container|image|network|volume)$/.test(first ?? '') && second === 'inspect') || THERE['docker']!.only!(words);
  } }])),
  ...Object.fromEntries(['docker-compose', 'podman-compose'].map((program): [string, Program] => [program, { ...THERE['docker']!, takes: COMPOSE_TAKES, only: (words) => /^(?:ps|ls|logs|top|images|version)$/.test(said(words, COMPOSE_TAKES)[0] ?? '') }])),
  brew: { flags: /^(?:-1|--(?:versions|json(?:=\w+)?|cask|formula|installed|full-name|pinned))$/, only: ([does, what]) => /^(?:list|info)$/.test(does?.text ?? '') || (does?.text === 'services' && (what === undefined || what.text === 'list')) },
  launchctl: { only: ([does]) => /^(?:list|print)$/.test(does?.text ?? '') },
  diskutil: { flags: /^-(?:plist|all)$/, only: ([does]) => /^(?:list|info)$/.test(does?.text ?? '') },
  apt: { flags: /^(?:-a|--(?:installed|upgradable|all-versions|manual-installed))$/, only: (words) => said(words, NONE)[0] === 'list' },
  dpkg: { flags: /^(?:-[lLsS]|--(?:list|listfiles|status|search))$/, only: ([does]) => does?.text.startsWith('-') === true },
  rpm: { flags: /^(?:-q[acdfgilpR]*|--(?:last|changelog|provides|requires|whatprovides|whatrequires|scripts|(?:qf|queryformat)=.*))$/, takes: /^--(?:qf|queryformat)$/, only: ([does]) => /^-q/.test(does?.text ?? '') },
  ...Object.fromEntries(['yum', 'dnf'].map((program): [string, Program] => [program, { flags: /^(?:-[qC]|--(?:installed|available|showduplicates|all|quiet))$/, only: (words) => /^(?:list|info)$/.test(said(words, NONE)[0] ?? '') }])),
  fdisk: { flags: /^-l$/, only: ([does]) => does?.text === '-l' },
  // Whether one still runs: nothing is sent to it.
  kill: { flags: /^-0$/, only: ([signal, ...them]) => signal?.text === '-0' && them.length > 0 },
  certbot: { only: (words) => words.length === 1 && words[0]!.text === 'certificates' },
  systemctl: { ...THERE['systemctl']!, only: (words) => said(words, UNIT_TAKES)[0] === 'cat' || THERE['systemctl']!.only!(words) },
  journalctl: { flags: /^-/, only: (words) => !words.some(({ text }) => KEEPS_LOG.test(text)) },
  psql: { flags: /^(?:-[lqtAxX]+|--(?:list|tuples-only|no-align|quiet|no-psqlrc|(?:host|port|username)=.*))$/, takes: /^(?:-[hpU]|--(?:host|port|username))$/, most: 0, only: (words) => words.some(({ text }) => /^(?:-[qtAxX]*l|--list$)/.test(text)) },
  service: { flags: /^--(?:status-all|no-pager|full)$/, only: ([name, does, ...more]) => (name?.text === '--status-all' ? does === undefined : name?.text.startsWith('-') === false && does?.text === 'status' && more.every(({ text }) => text.startsWith('-'))) },
};
/** A service's own script by its path, as what it is: `/etc/init.d/nginx restart` is `service nginx restart`. */
export function asService(words: readonly Word[]): readonly Word[] {
  const [head, ...rest] = words;
  const its = head === undefined || head.open ? null : /^(?:\/usr\/local)?\/etc\/(?:init|rc)\.d\/(?:[^/]+\/)*([^/]+)$/.exec(head.text);
  return its === null ? words : [{ ...head!, text: 'service' }, { ...head!, text: its[1]! }, ...rest];
}

/** Whether a program of the machine, or one that works on a database, is only asked which one it is. */
const saysVersion = ([head, asked, ...more]: readonly Word[]): boolean =>
  head !== undefined && asked?.bare === true && more.length === 0 && (MACHINE.has(head.text) || DATABASE.has(head.text)) && (asked.text === '--version' || /^(?:(?:redis-cli|redis-server|pm2|docker-compose) -v|(?:mysql\w*|mariadb|psql|pg_\w+|createdb) -V)$/.test(`${head.text} ${asked.text}`));

/** What is run by `sudo`, without the options that say as whom, and that nothing is asked. */
function pastSudo(words: readonly Word[]): readonly Word[] {
  let its = words;
  while (/^-(?:[nHE]+|u)$/.test(its[0]?.text ?? '')) its = its.slice(its[0]!.text === '-u' ? 2 : 1);
  return its;
}

/** Programs that say their version and end, given that alone. */
const VERSIONS: ReadonlySet<string> = new Set(['node', 'npm', 'bun', 'deno', 'python', 'python3', 'pip', 'pip3', 'uv', 'ruby', 'perl', 'php', 'go', 'rustc', 'cargo', 'java', 'gcc', 'g++', 'clang', 'cmake', 'make', 'docker', 'swift', 'dotnet', 'git', 'rg', 'jq', 'gh']);
const VERSION = /^(?:--version|-v|-V|-version|version)$/;

const DIFF_FLAGS = String.raw`-[pstuwbRaWz]+|-U\d+|-[MCD]\d*%?|--(?:stat|numstat|shortstat|summary|name-only|name-status|cached|staged|patch|no-patch|patch-with-stat|compact-summary|dirstat|raw|colou?r|no-colou?r|word-diff|color-words|color-moved|minimal|patience|histogram|ignore-all-space|ignore-space-change|ignore-space-at-eol|ignore-cr-at-eol|ignore-blank-lines|ignore-submodules|no-ext-diff|no-textconv|text|binary|full-index|abbrev|find-renames|find-copies|no-renames|diff-filter|unified|inter-hunk-context|relative|merge-base|exit-code|quiet|check|function-context|submodule|no-prefix|cc)(?:=.*)?`;
const LOG_FLAGS = String.raw`-\d+|-n\d+|-[SGL].+|-[iEFPgcm]|--(?:oneline|graph|no-graph|decorate|no-decorate|all|branches|tags|remotes|since|until|after|before|author|committer|grep|all-match|invert-grep|regexp-ignore-case|max-count|skip|merges|no-merges|min-parents|max-parents|first-parent|reverse|follow|pretty|format|date|abbrev-commit|no-abbrev-commit|topo-order|date-order|author-date-order|left-right|left-only|right-only|cherry-pick|cherry-mark|cherry|boundary|ancestry-path|simplify-by-decoration|full-history|no-walk|walk-reflogs|count|parents|children|notes|no-notes|root|source|log-size|mailmap|use-mailmap|numbered|summary|email|not)(?:=.*)?`;
const LOG_TAKES = /^(?:-[nSGLU]|--(?:since|until|after|before|author|committer|grep|max-count|skip|date|format|diff-filter))$/;
const all = (...parts: readonly string[]): RegExp => new RegExp(`^(?:${parts.join('|')})$`);
/** A form with a signature's state in it has a program check the signature. */
const noSignature = (words: readonly Word[]): boolean => !words.some(({ text }) => /%G/.test(text));
const LOG: Program = { flags: all(DIFF_FLAGS, LOG_FLAGS), takes: LOG_TAKES, only: noSignature };
/** Only when one of these says that names are looked for, not made. */
const named = (listing: RegExp) => (words: readonly Word[]): boolean => noSignature(words) && (words.every(({ text }) => text.startsWith('-')) || words.some(({ text }) => listing.test(text)));
/** The next word is one of these, or there is none. */
const first = (does: RegExp, alone: boolean) => (words: readonly Word[]): boolean => (words[0] === undefined ? alone : does.test(words[0].text));

/** What of git only looks. */
const GIT: Readonly<Record<string, Program>> = {
  status: { flags: /^-(?:[sbvz]+|u(?:no|all|normal)?)$|^--(?:short|branch|long|verbose|ahead-behind|no-ahead-behind|show-stash|no-renames|(?:porcelain|untracked-files|ignored|ignore-submodules|column|find-renames)(?:=.*)?)$/ },
  diff: { flags: all(DIFF_FLAGS) , takes: /^(?:-U|--diff-filter)$/ },
  log: LOG,
  show: LOG,
  shortlog: { ...LOG, flags: all(DIFF_FLAGS, LOG_FLAGS, '-[sne]+') },
  'rev-list': LOG,
  reflog: { ...LOG, only: (words) => noSignature(words) && !words.some(({ text }) => /^(?:expire|delete|drop|write)$/.test(text)) },
  blame: { flags: /^-(?:[bcefklnpstw]+|[LMC].*)$|^--(?:date|porcelain|line-porcelain|show-email|show-name|show-number|root|abbrev|color-lines|color-by-age|first-parent|ignore-rev)(?:=.*)?$/, takes: /^(?:-L|--(?:date|ignore-rev))$/ },
  'rev-parse': { flags: /^--?[a-z][\w-]*(?:=.*)?$/ },
  'ls-files': { flags: /^-[cdmosiktuvz]+$|^--(?:cached|deleted|modified|others|ignored|stage|unmerged|killed|directory|exclude-standard|error-unmatch|full-name|recurse-submodules|eol|(?:exclude|abbrev|format)=.*)$/, takes: /^-[x]$/ },
  'ls-tree': { flags: /^-[drtlz]+$|^--(?:name-only|name-status|long|full-name|full-tree|object-only|(?:abbrev|format)=.*)$/ },
  'cat-file': { flags: /^-[ptse]$/ },
  'merge-base': { flags: /^(?:-a|--(?:all|octopus|independent|is-ancestor|fork-point))$/ },
  'name-rev': { flags: /^--(?:tags|name-only|always|(?:refs|exclude)=.*)$/ },
  describe: { flags: /^--(?:all|tags|contains|always|long|exact-match|first-parent|(?:abbrev|dirty|match|exclude|candidates)(?:=.*)?)$/, takes: /^--(?:match|exclude)$/ },
  'show-ref': { flags: /^-[dsq]+$|^--(?:head|heads|tags|branches|hash|verify|quiet|abbrev|dereference)(?:=.*)?$/ },
  'for-each-ref': { flags: /^--(?:format|sort|count|points-at|merged|no-merged|contains|no-contains)(?:=.*)?$/, only: noSignature },
  'check-ignore': { flags: /^-[qvnz]+$|^--(?:quiet|verbose|non-matching|no-index)$/ },
  'count-objects': { flags: /^-[vH]+$/ },
  branch: { flags: /^-(?:[arvilq]+)$|^--(?:list|all|remotes|show-current|ignore-case|no-color|(?:color|column|sort|format|merged|no-merged|contains|no-contains|points-at|abbrev)(?:=.*)?)$/, only: named(/^(?:-[arvi]*l[arvi]*|--(?:list|merged|no-merged|contains|no-contains|points-at))$/) },
  tag: { flags: /^-(?:[li]+|n\d*)$|^--(?:list|ignore-case|(?:sort|format|merged|no-merged|contains|no-contains|points-at|column|color)(?:=.*)?)$/, only: named(/^(?:-[li]*l[li]*|--(?:list|merged|no-merged|contains|no-contains|points-at))$/) },
  remote: { flags: /^(?:-v|--verbose|--all|--push)$/, only: (words) => words.every(({ text }) => text.startsWith('-')) || words[0]!.text === 'get-url' },
  stash: { flags: all(DIFF_FLAGS, LOG_FLAGS), only: (words) => noSignature(words) && first(/^(?:list|show)$/, false)(words) },
  worktree: { flags: /^(?:-v|-z|--(?:porcelain|verbose))$/, only: first(/^list$/, false) },
  config: { flags: /^--(?:get|get-all|local|global|system|show-origin|show-scope|type=\w+|bool|int|path)$/, only: (words) => words.some(({ text }) => /^--get(?:-all)?$/.test(text)) && !words.some(({ text }) => /extraheader|token|password|passwd|secret|credential|cookie/i.test(text)) },
  grep: {
    ...GREP,
    words: 1,
    flags: /^-(?:[EFPGiovwcnxhHlLqIaWpr]+|[ABCm]\d+|\d+)$|^--(?:cached|extended-regexp|fixed-strings|perl-regexp|ignore-case|invert-match|word-regexp|count|colou?r(?:=\w+)?|files-with-matches|files-without-match|name-only|only-matching|quiet|line-number|column|heading|break|show-function|function-context|recurse-submodules|all-match|and|or|not|(?:max-depth|max-count|context|after-context|before-context)=.*)$/,
    takes: /^(?:-[ABCme]|--(?:max-depth|max-count))$/,
  },
};

/** Whether each option is one it may have, and what is left: its files. Undefined when one is not. */
function filesOf(program: Program, words: readonly Word[]): readonly Word[] | undefined {
  const files: Word[] = [];
  let before = words.some(({ text }) => program.said?.test(text) === true) ? 0 : (program.words ?? 0);
  let only = false;
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at]!;
    const { text } = word;
    if (!only && text === '--') only = true;
    else if (!only && (program.takes?.test(text) === true)) {
      at += 1;
      if (words[at] === undefined) return undefined;
    } else if (!only && ((text.startsWith('-') && text !== '-') || program.flags === FIND_ALONE)) {
      if (program.flags?.test(text) === true) continue;
      // `find`'s folders come first, before any test.
      if (program.flags === FIND_ALONE && !text.startsWith('-') && at === files.length) files.push(word);
      else return undefined;
    } else if (before > 0) before -= 1;
    else files.push(word);
  }
  return before > 0 || files.length > (program.most ?? Infinity) ? undefined : files;
}

/** The files and folders that a command which only looks is given, as its words say; undefined for one not known here, or with an option that is not. */
export function looksAt([head, ...rest]: readonly Word[]): readonly Word[] | undefined {
  const name = head?.text ?? '';
  const program = [ON_ITS_SERVER, THERE, PROGRAMS].find((some) => Object.hasOwn(some, name))?.[name];
  return program === undefined ? undefined : filesOf({ ...(Object.hasOwn(PRINTS, name) ? { words: PRINTS[name]! } : {}), ...program }, rest);
}

/** The folder a pattern stands in: what comes before the part that has it. */
const patternIn = (word: Word): Word => {
  const at = word.text.search(/[*?[]/);
  const folder = at < 0 ? '' : dirname(`${word.text.slice(0, at)}x`);
  return { ...word, text: folder === '' ? '.' : folder };
};

/** `there`: the line is run on another machine; `project`: on the server the project itself lies on. `far`: tells of an `ssh` in it, by its words, whether that only looks there. */
export function looksOnly(line: string, shell: { readonly cwd: string; readonly dialect?: Dialect | undefined; readonly user?: string; readonly there?: true | 'project'; readonly far?: (words: readonly Word[]) => boolean }): Looks | undefined {
  const commands = plainly(line, shell.dialect, true);
  if (commands === undefined) return undefined;
  const unnamed = new Set<string>();
  let cwd = shell.cwd;
  const known = shell.there === undefined ? PROGRAMS : { ...PROGRAMS, ...THERE, ...(shell.there === 'project' ? ON_ITS_SERVER : {}) };
  for (const [index, written] of commands.entries()) {
    const command = shell.there === 'project' ? { ...written, words: asService(written.words) } : written;
    const [head, ...rest] = command.words;
    if (shell.far !== undefined && head!.text === 'ssh' && head!.bare) {
      if (!shell.far(rest)) return undefined;
      continue;
    }
    // Asked with the rights of the machine's keeper: only for what tells how it stands, not for reading any file.
    // On the project's own server whatever only looks does so with them as well.
    const its = shell.there === undefined || head!.text !== 'sudo' ? undefined : shell.there === 'project' ? asService(pastSudo(rest)) : rest.slice(rest[0]?.text === '-n' ? 1 : 0);
    if (its !== undefined && (shell.there === 'project' ? its.length === 0 || its[0]!.text === 'cd' : !Object.hasOwn(THERE, its[0]?.text ?? ''))) return undefined;
    if (shell.there === 'project' && saysVersion(its ?? command.words)) continue;
    const seen = looks(its === undefined ? command : { ...command, words: its }, commands[index - 1], cwd, shell.user, known);
    if (seen === undefined) return undefined;
    for (const folder of seen.unnamed) unnamed.add(folder);
    cwd = seen.cwd;
  }
  return { unnamed: [...unnamed] };
}

function looks({ words }: Command, before: Command | undefined, cwd: string, user: string | undefined, known: Readonly<Record<string, Program>>): { readonly unnamed: readonly string[]; readonly cwd: string } | undefined {
  const [head, ...rest] = words;
  const name = head!.text;
  // A path may lead to anything of that name. `[` is a pattern only to the reader.
  if ((head!.pattern && name !== '[') || !/^(?:[a-z][\w+-]*|\[)$/.test(name) || (name !== '[' && !head!.bare)) return undefined;
  // `=name` is where a program is, `~name` someone's folder: read by some shells, and not told here.
  if (words.some(({ text, tilde, bare, open }) => open || (tilde && text !== '~' && !text.startsWith('~/')) || (bare && /^=./.test(text)))) return undefined;
  const at = (word: Word): string | undefined => pathOf(word, cwd, user);
  if (name === 'cd') {
    if (rest.length === 0 || rest.length > 1 || rest[0]!.pattern || rest[0]!.text.startsWith('-')) return undefined;
    const to = at(rest[0]!);
    // On one side of a pipe it goes there alone; what follows is somewhere else.
    return to === undefined || before?.then === '|' ? undefined : { unnamed: [], cwd: to };
  }
  if (VERSIONS.has(name) && rest.length === 1 && rest[0]!.bare && VERSION.test(rest[0]!.text)) return { unnamed: [], cwd };
  if (name === 'git') return git(rest) ? { unnamed: [], cwd } : undefined;
  const program = Object.hasOwn(known, name) ? known[name] : undefined;
  if (program === undefined || program.only?.(rest) === false) return undefined;
  const prints = Object.hasOwn(PRINTS, name);
  const files = filesOf({ ...(prints ? { words: PRINTS[name]! } : {}), ...program }, rest);
  if (files === undefined) return undefined;
  // Only names and sizes, not what is in the files.
  if (!prints) return { unnamed: [], cwd };
  const through = program.through === 'always' || rest.some(({ text }) => program.through instanceof RegExp && program.through.test(text));
  const unnamed: (string | undefined)[] = [];
  for (const file of files) {
    if (file.pattern) unnamed.push(at(patternIn(file)));
    else if (through && file.text !== '-') unnamed.push(at(file));
  }
  // Given nothing, a search goes through where it stands, unless a pipe hands it something.
  if (through && files.length === 0 && before?.then !== '|') unnamed.push(cwd);
  return unnamed.includes(undefined) ? undefined : { unnamed: unnamed as string[], cwd };
}

function git(words: readonly Word[]): boolean {
  let at = 0;
  // Before what it does: where, and without a pager. A setting given here (`-c`) may name a program.
  for (; words[at]?.text.startsWith('-') === true; at += 1) {
    if (words[at]!.text === '-C') at += 1;
    else if (!/^(?:--no-pager|-P|--no-optional-locks|--literal-pathspecs)$/.test(words[at]!.text)) return false;
  }
  const does = words[at]?.text ?? '';
  const program = Object.hasOwn(GIT, does) ? GIT[does] : undefined;
  const rest = words.slice(at + 1);
  return program !== undefined && program.only?.(rest) !== false && filesOf(program, rest) !== undefined;
}
