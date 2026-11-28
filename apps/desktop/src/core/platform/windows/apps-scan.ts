import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Read-only scan of Start-menu programs and Microsoft Store apps (Windows). */
export async function scanStartMenuApps(): Promise<{ name: string; path: string; args: string }[]> {
  // Read-only: lists Start-menu shortcuts that point to programs, and packaged (Store) apps.
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    '$sh=New-Object -ComObject WScript.Shell',
    '$out=New-Object System.Collections.ArrayList',
    "foreach($d in @(\"$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\",\"$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\")){",
    '  Get-ChildItem -LiteralPath $d -Recurse -Filter *.lnk | ForEach-Object {',
    '    $l=$sh.CreateShortcut($_.FullName)',
    "    if($l.TargetPath -and $l.TargetPath.ToLower().EndsWith('.exe') -and (Test-Path -LiteralPath $l.TargetPath)){",
    '      [void]$out.Add([pscustomobject]@{name=$_.BaseName;path=$l.TargetPath;args=$l.Arguments}) } } }',
    "Get-StartApps | Where-Object { $_.AppID -match '^[A-Za-z0-9._-]+_[a-z0-9]{13}![A-Za-z0-9._-]+$' } | ForEach-Object {",
    "  [void]$out.Add([pscustomobject]@{name=$_.Name;path=('aumid:'+$_.AppID);args=''}) }",
    '$out | ConvertTo-Json -Compress -Depth 2'
  ].join('\n');
  // -EncodedCommand (UTF-16LE base64) avoids any command-line quoting issues
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    windowsHide: true,
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8'
  });
  const text = stdout.trim();
  if (!text) return [];
  const parsed = JSON.parse(text) as { name?: unknown; path?: unknown; args?: unknown } | { name?: unknown; path?: unknown; args?: unknown }[];
  return (Array.isArray(parsed) ? parsed : [parsed])
    .filter((x) => typeof x.name === 'string' && typeof x.path === 'string')
    .map((x) => ({ name: String(x.name), path: String(x.path), args: typeof x.args === 'string' ? x.args : '' }));
}
