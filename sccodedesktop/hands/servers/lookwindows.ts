/**
 * How a server that runs Windows is read: by the PowerShell that comes with it, given this script on its input, as `sh`
 * is elsewhere (`look.ts`), and saying the same lines. Nothing is written there, nothing installed.
 *
 * `-Command -` reads commands from the input, a line at a time; what goes over several lines ends with an empty one, so
 * none may stand within a function. What it is sent and says is plain: no part of it is encoded or put together there,
 * so whoever looks after the server can read in its records what was run.
 */

import type { Wanted } from './look.ts';

/** The same whether commands there are read by cmd or by PowerShell. */
export const WINDOWS_READER = 'powershell -NoLogo -NoProfile -NonInteractive -Command -';
export const lookOnWindows = (wanted: readonly Wanted[]): string => `sccodeLook '${wanted.join('')}'\n`;

/**
 * How busy it is comes from the time its processors were idle since it was started, beside the time that passed for all
 * of them. Its network and disks are asked of .NET, which any account may; the rest of its management service, which an
 * account without rights may not: that is said once, and it is there all the same.
 */
export const windowsScript = (mark: string): string => String.raw`$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$sccodeOut = New-Object IO.StreamWriter ([Console]::OpenStandardOutput()), (New-Object Text.UTF8Encoding $false)
function sccodeSay([string[]]$lines) { $sccodeOut.Write(($lines -join [string][char]10) + [char]10); $sccodeOut.Flush() }

function sccodeAsk([string]$what) { Get-CimInstance -Query "SELECT $what" -OperationTimeoutSec 10 }

function sccodeDocker {
  $docker = Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -eq $docker) { return }
  $start = New-Object Diagnostics.ProcessStartInfo $docker.Path, 'ps -a --format "{{.Names}}|{{.Status}}"'
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  $its = [Diagnostics.Process]::Start($start)
  $its.StandardInput.Close(); $text = $its.StandardOutput.ReadToEndAsync(); $null = $its.StandardError.ReadToEndAsync()
  if (-not $its.WaitForExit(5000)) { $its.Kill(); throw 'docker gives no answer' }
  $text.Result -split '\r?\n'
}

function sccodeServices {
  $began = @{}
  foreach ($one in sccodeAsk 'ProcessId, CreationDate FROM Win32_Process') { $began[[string]$one.ProcessId] = $one.CreationDate }
  $now = Get-Date
  foreach ($one in sccodeAsk "Name, State, ProcessId, PathName FROM Win32_Service WHERE State = 'Running' OR (StartMode = 'Auto' AND State = 'Stopped' AND ExitCode <> 0 AND ExitCode <> 1077)") {
    $since = $began[[string]$one.ProcessId]
    $up = if ($one.State -eq 'Running' -and $null -ne $since) { [string][long][Math]::Max(0, ($now - $since).TotalSeconds) } else { '-' }
    $apart = [int]($null -ne $one.PathName -and $one.PathName -notmatch ('^"?' + [regex]::Escape($env:SystemRoot) + '\\'))
    "svc $(if ($one.State -eq 'Running') { 'ok' } else { 'bad' }) $up $apart $($one.Name)"
  }
}

function sccodeBegin {
  sccodeSay '@${mark} here'
  try {
    $caption = (sccodeAsk 'Caption FROM Win32_OperatingSystem').Caption
    $global:sccodeCores = [long](sccodeAsk 'NumberOfLogicalProcessors FROM Win32_ComputerSystem').NumberOfLogicalProcessors
    $shell = sccodeAsk "ParentProcessId FROM Win32_Process WHERE ProcessId = $PID"
    $shell = sccodeAsk "Name FROM Win32_Process WHERE ProcessId = $($shell.ParentProcessId)"
    sccodeSay "shell $($shell.Name)"
  } catch {
    $caption = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction SilentlyContinue).ProductName
    $global:sccodeCores = 0
    sccodeSay "unread $($_.Exception.Message -replace '\s+', ' ')"
  }
  sccodeSay "caption $caption", "ip $env:SSH_CONNECTION", '@${mark} ready'
}

function sccodeLook([string]$wanted) {
  sccodeSay '@${mark} begin'
  $said = New-Object Collections.Generic.List[string]
  if ($sccodeCores -gt 0) {
    try {
      $os = sccodeAsk 'TotalVisibleMemorySize, FreePhysicalMemory, LocalDateTime, LastBootUpTime FROM Win32_OperatingSystem'
      $idle = [long](sccodeAsk 'KernelModeTime FROM Win32_Process WHERE ProcessId = 0').KernelModeTime
      $all = [long]([Diagnostics.Stopwatch]::GetTimestamp() / [Diagnostics.Stopwatch]::Frequency * 1e7 * $sccodeCores)
      $said.Add("cores $sccodeCores")
      $said.Add("cpu $($all - $idle) 0 0 $idle")
      $said.Add("MemTotal: $($os.TotalVisibleMemorySize) kB")
      $said.Add("MemAvailable: $($os.FreePhysicalMemory) kB")
      $said.Add("up $([long]($os.LocalDateTime - $os.LastBootUpTime).TotalSeconds)")
      foreach ($one in [IO.DriveInfo]::GetDrives()) {
        if ($one.DriveType -eq 'Fixed' -and $one.IsReady) { $said.Add("disk $($one.TotalSize - $one.TotalFreeSpace) $($one.AvailableFreeSpace) $($one.Name.TrimEnd('\'))") }
      }
      foreach ($one in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($one.OperationalStatus -ne 'Up' -or $one.NetworkInterfaceType -in 'Loopback', 'Tunnel', 'Ppp') { continue }
        try { $sent = $one.GetIPStatistics() } catch { continue }
        $said.Add("nic $($sent.BytesReceived) $($sent.BytesSent) $([int]($one.GetIPProperties().GatewayAddresses.Count -gt 0)) $($one.Description)")
      }
      if ($wanted.Contains('p')) {
        $cpu = @{}; $memory = @{}
        foreach ($one in sccodeAsk 'Name, KernelModeTime, UserModeTime, WorkingSetSize FROM Win32_Process WHERE ProcessId <> 0') {
          $name = $one.Name -replace '\.exe$', ''
          $cpu[$name] += [long]$one.KernelModeTime + [long]$one.UserModeTime; $memory[$name] += [long]$one.WorkingSetSize
        }
        foreach ($name in $cpu.Keys) { $said.Add("ps $($cpu[$name])$([char]9)$($memory[$name])$([char]9)$name") }
        $said.Add('page 1')
      }
      if ($wanted.Contains('o')) {
        $said.Add('listens')
        try {
          $names = @{}
          foreach ($one in [Diagnostics.Process]::GetProcesses()) { $names[[string]$one.Id] = $one.ProcessName }
          foreach ($one in Get-NetTCPConnection -State Listen -ErrorAction Stop) { $said.Add("listen $($one.LocalAddress):$($one.LocalPort) $($names[[string]$one.OwningProcess])") }
        } catch {
          foreach ($one in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) { $said.Add("listen $one") }
        }
      }
      if ($wanted.Contains('s')) {
        try { $services = @(sccodeServices); $held = @(sccodeDocker); $said.Add('services'); $services | ForEach-Object { $said.Add($_) }; $said.Add('containers'); $held | ForEach-Object { $said.Add([string]$_) } } catch { }
      }
    } catch { }
  }
  $said.Add('@${mark} end')
  sccodeSay $said
}

sccodeBegin
`;
