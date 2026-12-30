import { win32 } from 'node:path'

function systemTool(name) {
  return win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name)
}

export function panelCommand(link, platform = process.platform) {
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

export function piCommand(platform = process.platform) {
  if (platform !== 'win32') return ['pi', ['--mode', 'rpc'], { detached: true }]
  return [
    systemTool('cmd.exe'), ['/d', '/s', '/c', 'pi --mode rpc'],
    { windowsHide: true, env: { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' } }
  ]
}

export function taskkill(pid) {
  return [systemTool('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], {
    windowsHide: true, timeout: 5000, stdio: 'pipe'
  }]
}
