import { spawn } from 'node:child_process'

const isWin = process.platform === 'win32'
const api = spawn(process.execPath, ['server/index.mjs'], { stdio: 'inherit' })
const vite = spawn(isWin ? 'npm.cmd' : 'npm', ['run', 'dev', '--', '--port', '5173', '--strictPort'], {
  stdio: 'inherit',
  shell: isWin,
})

const shutdown = () => {
  api.kill()
  vite.kill()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
api.on('exit', (code) => {
  if (code) vite.kill()
})
vite.on('exit', (code) => {
  if (code) api.kill()
})
