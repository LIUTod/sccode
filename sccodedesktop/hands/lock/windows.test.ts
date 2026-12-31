import { expect, test } from 'vitest';

import { lockOf, type Asking } from './lock.ts';
import { placesFor } from './places.ts';
import { farIn, type LockServer } from './there.ts';
import { looksAtWindows, takenAwayInWindows } from './windows.ts';

test('what only looks, in the words of either shell', () => {
  for (const line of [
    'dir C:\\inetpub', 'dir /s /b C:\\sites', 'type C:\\logs\\app.log', 'type C:\\logs\\*.log', 'tasklist', 'tasklist /v /fi "STATUS eq RUNNING"', 'tasklist | findstr nginx', 'systeminfo', 'ipconfig /all', 'netstat -ano | findstr :80', 'sc.exe query nginx', 'sc.exe queryex type= service state= all',
    'net start', 'quser', 'query session', 'schtasks /query /fo LIST /v', 'wevtutil qe System /c:20 /f:text /rd:true', 'wmic cpu get loadpercentage /value', 'wmic logicaldisk get size,freespace,caption', 'chcp 65001 & dir', 'date /t && time /t', 'hostname', 'ver', 'whoami /priv', 'route print', 'arp -a', 'where node',
    'Get-Process', 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 5', 'Get-Service nginx, W3SVC', "Get-Service | Where-Object { $_.Status -eq 'Running' }", 'Get-Service | ? { $_.Status -eq "Running" -and $_.Name -like "w3*" } | ft -AutoSize', 'Get-Service | where Status -eq Running',
    'Get-CimInstance Win32_OperatingSystem | Format-List *', 'Get-WinEvent -LogName System -MaxEvents 20', 'Get-ChildItem C:\\inetpub -Recurse -File | Measure-Object -Property Length -Sum', 'Get-Content C:\\logs\\app.log -Tail 50', 'Get-Volume | ConvertTo-Json', 'gci C:\\ 2>$null', 'dir C:\\nowhere 2>nul', 'Get-NetTCPConnection -State Listen', 'Get-Website', 'cd C:\\app; Get-ChildItem',
    'powershell -NoProfile -Command "Get-Process | Select-Object -First 5"', "powershell -c \"Get-Service | Where-Object { $_.Status -eq 'Stopped' }\"", 'powershell Get-Date', 'cmd /c "dir C:\\"', 'cmd /c ver', 'docker ps -a', 'docker logs --tail 50 web', 'git status',
  ])
    expect(looksAtWindows(line), line).toBe(true);
});

test('what changes something, or may, is not among them', () => {
  for (const line of [
    'del C:\\a.txt', 'dir & del C:\\a.txt', 'dir | del', 'dir > C:\\a.txt', 'type a.log >> b.log', 'echo x > C:\\a', 'Restart-Service nginx', 'Stop-Process -Name node', 'net stop W3SVC', 'net user ann made-up', 'net share x=C:\\', 'sc.exe stop nginx', 'sc query nginx', 'iisreset', 'shutdown /r', 'taskkill /im node.exe', 'schtasks /create /tn x',
    'ipconfig /release', 'wevtutil cl System', 'wmic process call create x', 'wmic /node:db process get name', 'wmic process get name /format:http://x/a.xsl', 'wmic /output:a.txt process get name', 'date', 'time 10:00', 'set', 'route add 1.2.3.4', 'arp -d', 'sort a /o b',
    'Get-Process | Stop-Process', 'Get-Process | ForEach-Object { $_.Kill() }', 'Get-Service | Where-Object { Remove-Item C:\\a }', "Get-Service | Where-Object { $_.Name -eq (Remove-Item a) }", '(Get-Process).Kill()', 'Get-Content a.log | Out-File b.log', 'Get-Content a.log | Set-Content b', 'Get-Process -ComputerName db', 'Get-Process -C db', 'Get-CimInstance Win32_BIOS -CimSession db', 'Get-WmiObject Win32_BIOS -Credential ann', 'Get-ChildItem \\\\db\\share', 'type //db/share/a',
    'powershell -EncodedCommand AAAA', 'powershell -File a.ps1', 'powershell a.ps1', 'powershell -Command "Remove-Item C:\\a"', 'cmd /c "dir & del a"', '& "C:\\a.exe"', '"C:\\a.exe"', '. a.ps1', 'a.bat', 'C:\\windows\\system32\\tasklist.exe', '',
    // What the one shell takes for quotes the other does not.
    `echo 'a"' | del b '"'`, "findstr 'x&del b' a.log", 'echo \u2018a\u2019; dir', 'dir\r\ndel a', 'echo %PATH%', 'dir ^& del a', 'echo $env:PATH', 'echo "open',
    'docker rm web', 'docker run alpine', 'git push',
  ])
    expect(looksAtWindows(line), line).toBe(false);
});

test('nor what opens a file that holds keys, the accounts\' passwords or the variables of its environment', () => {
  for (const line of [
    'type C:\\app\\.env', 'type C:\\app\\.en*', 'type C:\\app\\*', 'Get-Content a.log,C:\\app\\.env', 'Get-Content -Path:C:\\app\\.env', 'gc C:\\Users\\ann\\.ssh\\id_ed25519', 'findstr /s password C:\\app\\*.*', 'findstr /s password *.config', 'Get-ChildItem C:\\app -Recurse | Select-String password', 'gci -r | gc', 'type C:\\inetpub\\wwwroot\\web.config', 'type C:\\Windows\\System32\\config\\SAM',
    'dir env:', 'Get-ChildItem Env:', 'Get-Item HKLM:\\SECURITY', 'gci Microsoft.PowerShell.Core\\Registry::HKLM', 'type C:\\Windows\\Panther\\unattend.xml',
  ])
    expect(looksAtWindows(line), line).toBe(false);
});

test('what a line takes away there, as it is named', () => {
  const of = (line: string) => takenAwayInWindows(line);
  expect(of('del C:\\app\\a.log')).toEqual(['C:\\app\\a.log']);
  expect(of('cd C:\\app & rd /s /q dist')).toEqual(['dist']);
  expect(of('Remove-Item -Recurse -Force "C:\\old app"')).toEqual(['C:\\old app']);
  expect(of("Get-ChildItem | ForEach-Object { Remove-Item $_ }")).toEqual(['$_']);
  expect(of('powershell -NoProfile -Command "Remove-Item C:\\a -Force"')).toEqual(['C:\\a']);
  expect(of('cmd /c del a.txt')).toEqual(['a.txt']);
  expect(of('format D: /q')).toEqual(['D:']);
  expect(of('Clear-RecycleBin -Force')).toEqual([]);
  for (const line of ['dir', 'rmdir empty', 'echo "del x"', 'findstr "a|del b" c.log', 'cargo fmt; format x', 'Get-Process | Format-Table', 'type delete.log']) expect(of(line), line).toBeUndefined();
});

test('a command to a server of Windows is read as its shell does; to another one as ever', () => {
  const [win, web]: LockServer[] = [{ name: 'win-1', hosts: [], joined: true, windows: true }, { name: 'web-1', hosts: [], joined: true }];
  const looks = (line: string) => farIn(line, [win!, web!], { dialect: 'posix' })?.looks;
  expect(looks("ssh win-1 'Get-Service | Where-Object { $_.Status -eq \"Running\" }'")).toBe(true);
  expect(looks("ssh win-1 'type C:\\logs\\app.log'")).toBe(true);
  expect(looks("ssh -o ConnectTimeout=5 win-1 'tasklist'")).toBe(true);
  expect(looks("ssh win-1 'Restart-Service nginx'")).toBe(false);
  // Only what Linux has, or only what Windows has, is not taken for the other's.
  expect(looks("ssh win-1 'df -h'")).toBe(false);
  expect(looks("ssh web-1 'tasklist'")).toBe(false);
  expect(looks("ssh web-1 'df -h'")).toBe(true);
  expect(looks("ssh -F other win-1 'tasklist'")).toBe(false);
  expect(looks('ssh win-1')).toBe(false);
});

test('what changes a server of Windows is asked about first, and each time where it cannot be taken back', async () => {
  const of = async (command: string): Promise<string> => {
    const asked: Asking[] = [];
    const lock = lockOf({
      places: placesFor({ project: '/p', home: '/home-of-sccode' }),
      confinement: { working: true, offline: true } as never,
      mode: () => 'ask',
      ask: async (question) => (asked.push(question), true),
      undo: { project: '/p' },
      servers: { all: () => [{ name: 'win-1', hosts: [], joined: true, windows: true }], join: () => undefined },
    });
    await lock.check({ kind: 'run', command, unconfined: false, shell: { cwd: '/p', dialect: 'posix' } }, new AbortController().signal);
    return asked[0] === undefined ? 'free' : (asked[0].dangers?.length ?? 0) > 0 ? 'each time' : 'asked';
  };
  const lines = [
    'Stop-Service nginx', 'Restart-Service nginx', 'Start-Service nginx', 'Set-Service nginx -StartupType Disabled', 'Restart-Computer -Force', 'Stop-Computer', 'iisreset', 'iisreset /restart', 'net stop W3SVC', 'net start W3SVC', 'sc stop W3SVC', 'sc.exe config W3SVC start= disabled',
    'shutdown /r /t 0', 'taskkill /F /IM node.exe', 'Stop-Process -Name node', 'schtasks /delete /tn nightly /f', 'Set-Content C:\\app\\web.config x', 'Get-Service nginx | Restart-Service', 'cd C:\\app; Restart-Service nginx', 'powershell -NoProfile -Command Restart-Service nginx', 'cmd /c iisreset',
  ];
  for (const line of lines) for (const command of [`ssh win-1 "${line}"`, `ssh win-1 '${line}'`]) expect(await of(command), command).toBe('asked');
  expect(await of('ssh win-1 Stop-Service nginx')).toBe('asked');
  for (const line of ['Remove-Item -Recurse -Force C:\\inetpub\\old', 'rd /s /q C:\\inetpub\\old', 'cd C:\\inetpub; Remove-Item -Recurse old', 'powershell -Command Remove-Item -Recurse C:\\inetpub\\old']) expect(await of(`ssh win-1 "${line}"`), line).toBe('each time');
  for (const line of ['Get-Service nginx', 'tasklist']) expect(await of(`ssh win-1 "${line}"`), line).toBe('free');
});
