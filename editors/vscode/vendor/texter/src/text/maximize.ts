import * as vscode from 'vscode';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

/**
 * Maximizes VS Code windows. Extensions have no API for this, so Windows is asked directly;
 * elsewhere windows keep their size.
 */
export class Maximizer {
  private readonly pid = process.platform === 'win32' ? Number(process.env.VSCODE_PID) : NaN;
  private helper?: ChildProcess;
  private ready = false;

  /** Starts the helper, which takes a second or two, before it is needed. */
  warm() {
    if (this.helper || !Number.isInteger(this.pid) || this.pid <= 0) return;
    const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const helper = spawn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script(this.pid), 'utf16le').toString('base64')], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.helper = helper;
    this.ready = false;
    helper.stdout!.once('data', () => { if (this.helper === helper) this.ready = true; });
    // Cosmetic only: without PowerShell the window simply stays as it is.
    const gone = () => { if (this.helper === helper) this.helper = undefined; };
    helper.on('error', gone);
    helper.on('exit', gone);
    helper.stdin!.on('error', () => {});
  }

  /**
   * Call right before opening a window: it is maximized this many milliseconds after it appears,
   * without waiting for VS Code to finish opening it.
   */
  windowOpening(delay: number) {
    this.warm();
    // Started too late to tell the new window from the others; maximize() finds it by its title.
    if (this.ready) this.send('open ' + Math.round(delay));
  }

  /** Maximizes the window maximized last, or else the one with this title. */
  maximize(title: string) {
    this.send('max ' + Buffer.from(title, 'utf8').toString('base64'));
  }

  private send(line: string) {
    this.warm();
    this.helper?.stdin?.write(line + '\n');
  }

  dispose() {
    this.helper?.kill();
  }
}

/** Milliseconds from when the window appears. */
export function maximizeDelay(): number {
  const seconds = vscode.workspace.getConfiguration('mcsTexter').get<unknown>('maximizeDelay');
  // settings.json is written by hand, so it may hold anything.
  return typeof seconds === 'number' && seconds >= 0.1 && seconds <= 1.5 ? seconds * 1000 : 200;
}

// Declares the Windows functions by reflection: Add-Type would run the C# compiler, which takes seconds.
const script = (pid: number) => `
$m = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object Reflection.AssemblyName 'W'), 'Run').DefineDynamicModule('W')
$t = $m.DefineType('W', 'Public,Class')
function Add-Function($name, $result, $parameters) {
  $f = $t.DefinePInvokeMethod($name, 'user32.dll', 'Public,Static,PinvokeImpl', 'Standard', $result, $parameters, 'Winapi', 'Unicode')
  $f.SetImplementationFlags('PreserveSig')
}
Add-Function 'FindWindowExW' ([IntPtr]) @([IntPtr], [IntPtr], [string], [IntPtr])
Add-Function 'GetWindowThreadProcessId' ([uint32]) @([IntPtr], [uint32].MakeByRefType())
Add-Function 'GetWindowTextW' ([int]) @([IntPtr], [Text.StringBuilder], [int])
Add-Function 'IsWindowVisible' ([bool]) @([IntPtr])
Add-Function 'IsZoomed' ([bool]) @([IntPtr])
Add-Function 'ShowWindowAsync' ([bool]) @([IntPtr], [int])
$w = $t.CreateType()
function Get-Windows {
  $h = [IntPtr]::Zero
  while (($h = $w::FindWindowExW([IntPtr]::Zero, $h, 'Chrome_WidgetWin_1', [IntPtr]::Zero)) -ne [IntPtr]::Zero) {
    $owner = [uint32]0
    [void]$w::GetWindowThreadProcessId($h, [ref]$owner)
    if ($owner -eq ${pid} -and $w::IsWindowVisible($h)) { $h }
  }
}
function Find-Window($title) {
  $windows = @(Get-Windows)
  if ($windows -contains $script:last) { return $script:last }
  foreach ($h in $windows) {
    $text = New-Object Text.StringBuilder 1024
    [void]$w::GetWindowTextW($h, $text, 1024)
    if ($text.ToString().IndexOf($title, [StringComparison]::Ordinal) -ge 0) { return $h }
  }
}
# Until it has stayed maximized for a moment: VS Code may still be placing a new window.
function Set-Maximized($h) {
  $done = 0
  for ($i = 0; $i -lt 40 -and $done -lt 6; $i++) {
    if ($w::IsZoomed($h)) { $done++ } else { $done = 0; [void]$w::ShowWindowAsync($h, 3) }
    Start-Sleep -Milliseconds 50
  }
}
$last = [IntPtr]::Zero
[void]@(Get-Windows)
[Console]::Out.WriteLine('ready')
# Ends by itself when VS Code closes the pipe.
while ($line = [Console]::In.ReadLine()) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $name, $value = $line.Split(' ')
  if ($name -eq 'open') {
    $before = @(Get-Windows)
    $last = [IntPtr]::Zero
    while ($clock.ElapsedMilliseconds -lt 4000) {
      $h = @(Get-Windows) | Where-Object { $before -notcontains $_ } | Select-Object -First 1
      if ($null -ne $h) {
        $last = $h
        # Noticing the window and maximizing it take about this long.
        Start-Sleep -Milliseconds ([Math]::Max(0, [int]$value - 45))
        Set-Maximized $h
        break
      }
      Start-Sleep -Milliseconds 10
    }
    continue
  }
  $title = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($value))
  while ($clock.ElapsedMilliseconds -lt 3000) {
    $h = Find-Window $title
    if ($null -ne $h) {
      $last = $h
      Set-Maximized $h
      break
    }
    Start-Sleep -Milliseconds 50
  }
}
`;
