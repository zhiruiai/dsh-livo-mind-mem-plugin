import { execFileSync } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export async function findDsh() {
  if (process.env.DSH_CLI_JS) return resolve(process.env.DSH_CLI_JS);
  if (process.platform === 'win32') {
    const shim = execFileSync('where.exe', ['dsh.cmd'], { encoding: 'utf8' })
      .trim()
      .split(/\r?\n/)[0];
    return join(dirname(shim), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  }
  return realpath(execFileSync('which', ['dsh'], { encoding: 'utf8' }).trim());
}
