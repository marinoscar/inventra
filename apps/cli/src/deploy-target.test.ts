import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { uiFolder, withDefaultDeployment, withDefaultSource } from './deploy-target.js';

const target = (line: string) => withDefaultDeployment(line.split(' ').filter(Boolean), 'app-a').join(' ');

describe('the default deployment', () => {
  it.each(['doctor', 'install', 'update', 'status', 'about', 'certs', 'uninstall'])('deploy %s acts on this app', (command) => {
    expect(target(`deploy ${command} --json`)).toBe(`deploy ${command} --name app-a --json`);
  });

  it('covers the update runner', () => {
    expect(target('deploy runner status')).toBe('deploy runner status --name app-a');
  });

  it.each(['deploy update --name other', 'deploy update --name=other', 'deploy status --root /srv/x', 'deploy status --root=/srv/x'])(
    'keeps an explicit target: %s',
    (line) => expect(target(line)).toBe(line),
  );

  it.each(['', 'deploy', 'deploy list', 'deploy --help', 'deploy runner', 'login --server https://example.test'])('leaves "%s" alone', (line) => {
    expect(target(line)).toBe(line);
  });
});

describe('the source of an install', () => {
  const source = (line: string) => withDefaultSource(line.split(' '), 'owner/app-a').join(' ');

  it('is this app’s repository and main, wherever the command runs', () => {
    expect(source('deploy install --staging')).toBe('deploy install --repo https://github.com/owner/app-a.git --ref main --staging');
  });

  it('keeps what was asked for', () => {
    expect(source('deploy install --ref v1.2.0')).toBe('deploy install --repo https://github.com/owner/app-a.git --ref v1.2.0');
    expect(source('deploy install --repo=https://example.test/x.git')).toBe('deploy install --repo=https://example.test/x.git');
    expect(source('deploy update')).toBe('deploy update');
  });
});

describe('the terminal UI folder', () => {
  const folder = (...files: string[]) => uiFolder('app-a', '/cli', '/apps', (path) => files.includes(String(path)));
  const template = '/cli/infra/compose/.env.example';

  it('is the CLI’s own checkout until this app is installed', () => {
    expect(folder(template)).toBe('/cli');
    expect(folder()).toBeUndefined();
  });

  it('is this app’s deployment afterwards', () => {
    expect(folder(template, '/apps/app-a/repo/infra/compose/.env')).toBe('/apps/app-a');
  });

  it('finds the template in this checkout', () => {
    const checkout = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
    expect(uiFolder('no-such-app', checkout)).toBe(checkout);
  });
});
