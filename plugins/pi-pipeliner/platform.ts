import { win32 } from 'node:path'

import type { ExecFileOptions, ExecFileSyncOptions, SpawnOptionsWithoutStdio } from 'node:child_process'

function systemTool(name: string) {
  return win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name)
}

export function panelCommand(link: string, platform = process.platform): [string, string[], ExecFileOptions?] {
  if (platform === 'darwin') return ['/usr/bin/open', [link]]
  if (platform === 'win32') {
    return [
      systemTool('WindowsPowerShell\\v1.0\\powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:CODEX_PI_LINK -ErrorAction Stop'],
      { windowsHide: true, env: { ...process.env, CODEX_PI_LINK: link } }
    ]
  }
  return ['xdg-open', [link]]
}

export function piCommand(platform = process.platform): [string, string[], SpawnOptionsWithoutStdio] {
  if (platform !== 'win32') return ['pi', ['--mode', 'rpc'], { detached: true }]
  return [
    systemTool('cmd.exe'), ['/d', '/s', '/c', 'pi --mode rpc'],
    { windowsHide: true, env: { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' } }
  ]
}

export function taskkill(pid: number): [string, string[], ExecFileSyncOptions] {
  return [systemTool('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], {
    windowsHide: true, timeout: 5000, stdio: 'pipe'
  }]
}
