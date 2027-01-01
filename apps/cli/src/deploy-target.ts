import { existsSync } from 'node:fs';

/**
 * Which deployment a command acts on when nobody says.
 *
 * The platform's answer is "the only one on this server". That is wrong on a
 * server that already runs another app: `inventra deploy update` would update
 * THAT app, and a first `inventra deploy install` would be pointed at its
 * folder. So this CLI always means the deployment that carries its own name
 * (`/opt/infra/apps/inventra`), unless `--name` or `--root` says otherwise.
 */

const DEPLOY_COMMANDS = new Set(['doctor', 'install', 'update', 'status', 'about', 'certs', 'uninstall']);
const RUNNER_COMMANDS = new Set(['install', 'uninstall', 'status', 'process']);

const isTargetFlag = (arg: string) => /^--(name|root)(=|$)/.test(arg);

/** `argv` (arguments only) with `--name <name>` added to a deploy command that names no target. */
export function withDefaultDeployment(argv: readonly string[], name: string): string[] {
  const [group, command, runnerCommand] = argv;
  const depth = command === 'runner' ? 3 : 2;
  const targetsOne =
    group === 'deploy' &&
    (command === 'runner' ? RUNNER_COMMANDS.has(runnerCommand ?? '') : DEPLOY_COMMANDS.has(command ?? ''));
  if (!targetsOne || argv.some(isTargetFlag)) return [...argv];
  return [...argv.slice(0, depth), '--name', name, ...argv.slice(depth)];
}

/**
 * `argv` with this app's own repository on a `deploy install` that names none.
 *
 * The platform reads it from the git checkout the command is run in: from a
 * home folder that is an error, and from another project's checkout it would
 * install that project under this app's name.
 */
export function withDefaultSource(argv: readonly string[], repoSlug: string): string[] {
  if (argv[0] !== 'deploy' || argv[1] !== 'install') return [...argv];
  const has = (flag: string) => argv.some((arg) => arg === flag || arg.startsWith(`${flag}=`));
  if (has('--repo')) return [...argv];
  const source = ['--repo', `https://github.com/${repoSlug}.git`, ...(has('--ref') ? [] : ['--ref', 'main'])];
  return [...argv.slice(0, 2), ...source, ...argv.slice(2)];
}

/**
 * The folder to start the terminal UI in. It takes no flags: it suggests the
 * deployment the current folder is in, and reads the install wizard's
 * questions, the repository and the branch from the current git checkout. So
 * it starts in this app's deployment once there is one, and until then in the
 * checkout this CLI was built from. Undefined: stay where we are.
 */
export function uiFolder(name: string, cliCheckout: string, appsRoot = '/opt/infra/apps', exists = existsSync): string | undefined {
  const deployment = `${appsRoot}/${name}`;
  if (exists(`${deployment}/repo/infra/compose/.env`)) return deployment;
  return exists(`${cliCheckout}/infra/compose/.env.example`) ? cliCheckout : undefined;
}
