import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * `qcli_scaffold_plugin`: runs `qodalis init` (the `qd` tool) non-interactively. For a web
 * plugin inside a web-cli checkout it creates `packages/plugins/<name>`; anywhere else a
 * standalone `qodalis-cli-<name>` project (and installs its dependencies). Console and
 * server plugins need `qodalis`. If `qodalis` cannot be resolved, web plugins fall back to
 * the old `@qodalis/create-cli-plugin`.
 */
export const SCAFFOLD_PACKAGE = 'qodalis@latest';
/** Used only when `qodalis` cannot be resolved (web plugins only). */
export const LEGACY_SCAFFOLD_PACKAGE = '@qodalis/create-cli-plugin@latest';
export const PLUGIN_KINDS = ['web', 'console', 'server'] as const;
export const SERVER_PLATFORMS = ['node', 'python', 'dotnet'] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];
export type ServerPlatform = (typeof SERVER_PLATFORMS)[number];
export const SCAFFOLD_TIMEOUT_MS = 5 * 60_000;
const OUTPUT_LIMIT = 6000;

export type ScaffoldArgs = {
    description?: string | undefined;
    directory?: string | undefined;
    kind?: string | undefined;
    name: string;
    /** Full npm package name (not in the web-cli monorepo); wins over scope */
    package?: string | undefined;
    /** One or several of node, python, dotnet (server only); a comma list is accepted */
    platform?: string | string[] | undefined;
    processorName?: string | undefined;
    /** npm scope with or without @ (not in the web-cli monorepo; also names the Python and NuGet packages of a server plugin) */
    scope?: string | undefined;
    /** Console pages and server plugins: the title shown in the Console and the store */
    title?: string | undefined;
    /** Console pages and server plugins: one emoji */
    icon?: string | undefined;
};

export type ScaffoldPlan = {
    /** Arguments after `npx` */
    args: string[];
    cwd: string;
    kind: PluginKind;
    /** `npx` arguments of the old create-cli-plugin, for the fallback (web only) */
    legacyArgs: string[] | undefined;
    monorepo: string | undefined;
    name: string;
    processorName: string;
    /** Where the plugin goes (web); for console and server the new folders are detected */
    target: string | undefined;
};

export class ScaffoldError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ScaffoldError';
    }
}

const toPascalCase = (name: string): string =>
    name
        .split(/[-_\s]+/)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join('');

/** The web-cli monorepo root above `dir` (same rule as create-cli-plugin), if any. */
export const detectMonorepo = (dir: string): string | undefined => {
    let current = path.resolve(dir);
    for (;;) {
        const workspace = path.join(current, 'pnpm-workspace.yaml');
        if (
            existsSync(workspace) &&
            existsSync(path.join(current, 'packages', 'plugins')) &&
            readFileSync(workspace, 'utf8').includes('packages/plugins')
        ) {
            return current;
        }
        const parent = path.dirname(current);
        if (parent === current) {
            return undefined;
        }
        current = parent;
    }
};

/** Validates the arguments and works out where the plugin goes; throws {@link ScaffoldError}. */
export const planScaffold = (input: ScaffoldArgs, cwd = process.cwd()): ScaffoldPlan => {
    const name = (input.name ?? '').trim();
    if (!/^[a-z][a-z0-9-]*$/.test(name) || name.endsWith('-') || name.includes('--')) {
        throw new ScaffoldError(
            `Invalid plugin name "${name}": use lowercase letters, digits and single hyphens, starting with a letter (e.g. "weather" or "json-tools").`,
        );
    }
    if (name.startsWith('cli-')) {
        throw new ScaffoldError(
            `Invalid plugin name "${name}": leave out the "cli-" prefix, it is added to the package name (@qodalis/cli-${name.slice(4)}).`,
        );
    }
    if (name.length > 50) {
        throw new ScaffoldError('Invalid plugin name: at most 50 characters.');
    }
    const kind = (input.kind?.trim() || 'web') as PluginKind;
    if (!PLUGIN_KINDS.includes(kind)) {
        throw new ScaffoldError(
            `Invalid kind "${input.kind}": use ${PLUGIN_KINDS.join(', ')} (default web).`,
        );
    }
    const web = kind === 'web';
    const processorName = input.processorName?.trim() || toPascalCase(name);
    if (web && !/^[A-Z][A-Za-z0-9]*$/.test(processorName)) {
        throw new ScaffoldError(
            `Invalid processorName "${processorName}": PascalCase letters and digits (e.g. "Weather"; the class becomes Cli${processorName}CommandProcessor).`,
        );
    }
    if (!web && input.processorName?.trim()) {
        throw new ScaffoldError('processorName applies to kind "web" only.');
    }
    const description = input.description?.trim();
    if (
        description !== undefined &&
        (description.length > 200 || /[\0-\x1f"`$\\]/.test(description))
    ) {
        throw new ScaffoldError(
            'Invalid description: one line of at most 200 characters, without quotes, backticks, $ or backslashes.',
        );
    }
    const scope = input.scope?.trim();
    if (scope && !/^@?[a-z0-9][a-z0-9._~-]*$/.test(scope)) {
        throw new ScaffoldError(
            `Invalid scope "${scope}": an npm scope such as "acme" or "@acme".`,
        );
    }
    const packageName = input.package?.trim();
    if (
        packageName &&
        !/^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/.test(packageName)
    ) {
        throw new ScaffoldError(
            `Invalid package "${packageName}": a full npm package name such as "@acme/cli-weather".`,
        );
    }
    const title = input.title?.trim();
    const icon = input.icon?.trim();
    if (web && (title || icon)) {
        throw new ScaffoldError('title and icon apply to kinds "console" and "server" only.');
    }
    if (
        title !== undefined &&
        (title === '' || title.length > 60 || /[\0-\x1f"`$\\]/.test(title))
    ) {
        throw new ScaffoldError(
            'Invalid title: one line of at most 60 characters, without quotes, backticks, $ or backslashes.',
        );
    }
    if (icon !== undefined && (icon === '' || icon.length > 8 || /[\s"`$\\]/.test(icon))) {
        throw new ScaffoldError('Invalid icon: one emoji.');
    }
    if (process.platform === 'win32') {
        // cmd.exe expands %VAR% inside the quoted arguments of npx.cmd
        for (const value of [description, scope, packageName, title, icon, name]) {
            if (value?.includes('%')) {
                throw new ScaffoldError('Arguments must not contain "%" on Windows.');
            }
        }
    }
    const rawPlatforms = Array.isArray(input.platform)
        ? input.platform
        : (input.platform ?? '').split(',');
    const platforms = [
        ...new Set(rawPlatforms.map((p) => p.trim().toLowerCase()).filter((p) => p !== '')),
    ];
    for (const platform of platforms) {
        if (!SERVER_PLATFORMS.includes(platform as ServerPlatform)) {
            throw new ScaffoldError(
                `Invalid platform "${platform}": use ${SERVER_PLATFORMS.join(', ')}.`,
            );
        }
    }
    if (platforms.length > 0 && kind !== 'server') {
        throw new ScaffoldError('platform applies to kind "server" only.');
    }
    const dir = path.resolve(cwd, input.directory?.trim() || '.');
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
        throw new ScaffoldError(`Directory ${dir} does not exist.`);
    }
    const monorepo = web ? detectMonorepo(dir) : undefined;
    if (monorepo && (scope || packageName)) {
        throw new ScaffoldError(
            'scope and package are not valid inside the web-cli monorepo: plugins there are always @qodalis/cli-<name>.',
        );
    }
    const target = web
        ? monorepo
            ? path.join(monorepo, 'packages', 'plugins', name)
            : path.join(dir, `qodalis-cli-${name}`)
        : undefined;
    if (target && existsSync(target)) {
        throw new ScaffoldError(`${target} already exists; pick another name or directory.`);
    }
    const args = ['-y', SCAFFOLD_PACKAGE, 'init', '--kind', kind, '--name', name];
    if (web) {
        args.push('--processor-name', processorName);
    }
    if (description) {
        args.push('--description', description);
    }
    if (scope) {
        args.push('--scope', scope);
    }
    if (packageName) {
        args.push('--package', packageName);
    }
    if (title) {
        args.push('--title', title);
    }
    if (icon) {
        args.push('--icon', icon);
    }
    if (platforms.length > 0) {
        args.push('--platform', platforms.join(','));
    }
    let legacyArgs: string[] | undefined;
    if (web && !scope && !packageName) {
        legacyArgs = [
            '-y',
            LEGACY_SCAFFOLD_PACKAGE,
            '--name',
            name,
            '--processor-name',
            processorName,
        ];
        if (description) {
            legacyArgs.push('--description', description);
        }
    }
    return { args, cwd: dir, kind, legacyArgs, monorepo, name, processorName, target };
};

export type RunResult = { code: number | null; output: string; timedOut: boolean };
export type Runner = (
    command: string,
    args: string[],
    options: { cwd: string; signal?: AbortSignal | undefined; timeoutMs: number },
) => Promise<RunResult>;

/** Runs a command without a TTY, stdin closed, capturing stdout and stderr together. */
export const runCommand: Runner = (command, args, options) =>
    new Promise((resolve, reject) => {
        const windows = process.platform === 'win32';
        // npx is a .cmd on Windows, which needs a shell; the arguments are validated
        // (no quotes or shell metacharacters) and quoted.
        const viaShell = windows && command === 'npx';
        const child = spawn(
            viaShell ? 'npx.cmd' : command,
            viaShell ? args.map((a) => `"${a}"`) : args,
            {
                cwd: options.cwd,
                // Own process group on POSIX, so a timeout also stops npm install below npx.
                detached: !windows,
                env: { ...process.env, CI: 'true', npm_config_yes: 'true' },
                shell: viaShell,
                stdio: ['ignore', 'pipe', 'pipe'],
            },
        );
        let output = '';
        let timedOut = false;
        const append = (chunk: Buffer): void => {
            output += chunk.toString();
            if (output.length > OUTPUT_LIMIT * 4) {
                output = output.slice(-OUTPUT_LIMIT * 2);
            }
        };
        child.stdout.on('data', append);
        child.stderr.on('data', append);
        const signalTree = (signal: NodeJS.Signals): void => {
            try {
                if (!windows && child.pid) {
                    process.kill(-child.pid, signal);
                } else {
                    child.kill(signal);
                }
            } catch {
                // already gone
            }
        };
        const kill = (): void => {
            signalTree('SIGTERM');
            setTimeout(() => signalTree('SIGKILL'), 3000).unref();
        };
        const timer = setTimeout(() => {
            timedOut = true;
            kill();
        }, options.timeoutMs);
        options.signal?.addEventListener('abort', kill, { once: true });
        child.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', kill);
            resolve({ code, output, timedOut });
        });
    });

/** Files under `dir`, relative, without node_modules / dist / .git. */
export const listFiles = (dir: string, limit = 200): string[] => {
    const files: string[] = [];
    const walk = (current: string): void => {
        for (const entry of readdirSync(current, { withFileTypes: true })) {
            if (files.length >= limit) {
                return;
            }
            if (['node_modules', 'dist', '.git'].includes(entry.name)) {
                continue;
            }
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                walk(full);
            } else {
                files.push(path.relative(dir, full).split(path.sep).join('/'));
            }
        }
    };
    if (existsSync(dir)) {
        walk(dir);
    }
    return files.sort();
};

const stripAnsi = (text: string): string => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

const tail = (text: string): string => {
    const clean = stripAnsi(text).trim();
    return clean.length > OUTPUT_LIMIT ? `…${clean.slice(-OUTPUT_LIMIT)}` : clean;
};

export type ScaffoldResult = { isError: boolean; text: string };

/**
 * `qodalis` cannot be resolved: npx failed to resolve that package itself. A 404 for something else
 * (a dependency of the project, `qodalis-...`, `qodalis/x`) must not match.
 */
export const qodalisMissing = (output: string): boolean =>
    /404 Not Found - GET https:\/\/[^\s/]+\/qodalis(?![-\w/%@.])/i.test(output) ||
    /404\s+'qodalis@[^']*' is not in this registry/i.test(output);

const topLevel = (dir: string): Set<string> =>
    new Set(readdirSync(dir).filter((entry) => !entry.startsWith('.')));

/** Runs `qodalis init` for a validated plan and describes what it created. */
export const scaffoldPlugin = async (
    plan: ScaffoldPlan,
    options: { runner?: Runner; signal?: AbortSignal | undefined; timeoutMs?: number } = {},
): Promise<ScaffoldResult> => {
    const timeoutMs = options.timeoutMs ?? SCAFFOLD_TIMEOUT_MS;
    const run = options.runner ?? runCommand;
    const before = topLevel(plan.cwd);
    const exec = (args: string[]): Promise<RunResult> =>
        run('npx', args, { cwd: plan.cwd, signal: options.signal, timeoutMs });
    let args = plan.args;
    let result = await exec(args);
    let note = '';
    const createdSomething = (): boolean =>
        plan.target
            ? existsSync(plan.target)
            : [...topLevel(plan.cwd)].some((entry) => !before.has(entry));
    if (
        !result.timedOut &&
        result.code !== 0 &&
        qodalisMissing(result.output) &&
        !createdSomething()
    ) {
        if (!plan.legacyArgs) {
            return {
                isError: true,
                text: `Scaffolding a ${plan.kind} plugin${plan.kind === 'web' ? ' with a custom scope or package' : ''} needs the \`qodalis\` package (\`npx qodalis init\`, the qd tool), which could not be resolved from npm. Only a plain web plugin can be scaffolded until it is.`,
            };
        }
        args = plan.legacyArgs;
        note = `\`qodalis\` is not resolvable from npm; scaffolded with the older ${LEGACY_SCAFFOLD_PACKAGE} instead (once \`qodalis\` is out, use \`npx qodalis init\`).\n\n`;
        result = await exec(args);
    }
    const command = `npx ${args.join(' ')}`;
    // qd writes the project first and installs after: a failed install (EINSTALL) leaves a usable project.
    if (
        !result.timedOut &&
        result.code !== 0 &&
        /\bEINSTALL\b/.test(result.output) &&
        createdSomething()
    ) {
        note += `Warning: the project was created, but qd could not install its dependencies (see the end of the output). Run the install in the project folder yourself (for pnpm: \`pnpm install\`, then \`pnpm approve-builds\` if it reports ignored build scripts).\n\n`;
        result = { ...result, code: 0 };
    }
    if (result.timedOut || result.code !== 0) {
        const why = result.timedOut
            ? `timed out after ${Math.round(timeoutMs / 1000)} s`
            : `exited with code ${result.code}`;
        return {
            isError: true,
            text: `\`${command}\` (in ${plan.cwd}) ${why}.\n\nOutput:\n${tail(result.output)}`,
        };
    }
    if (plan.kind !== 'web') {
        const created = [...topLevel(plan.cwd)].filter((entry) => !before.has(entry)).sort();
        const dirs = created.map((entry) => path.join(plan.cwd, entry));
        const files = dirs.flatMap((d) =>
            statSync(d).isDirectory()
                ? listFiles(d).map((f) => `${path.basename(d)}/${f}`)
                : [path.basename(d)],
        );
        return {
            isError: false,
            text: [
                `${note}Created the ${plan.name} ${plan.kind} plugin in ${plan.cwd}${dirs.length ? ` (${dirs.join(', ')})` : ''}.`,
                '',
                `Files (${files.length}):`,
                ...files.slice(0, 200).map((f) => `- ${f}`),
                '',
                'Next steps: follow the "Next steps" printed below, implement the command, build and test it.',
                'Look up the APIs with qcli_api and the guide with qcli_docs_search.',
                '',
                `Output of \`${command}\`:`,
                tail(result.output),
            ].join('\n'),
        };
    }
    const target = plan.target!;
    const files = listFiles(target);
    const className = `Cli${plan.processorName}CommandProcessor`;
    const steps = plan.monorepo
        ? [
              `Implement the command in ${target}/src/lib/processors/ (class ${className}).`,
              `Build: \`pnpm nx build ${plan.name}\`; test: \`pnpm nx test ${plan.name}\`.`,
              'Register the module in a demo app (e.g. apps/demo-angular) to try it.',
          ]
        : [
              `Implement the command in ${target}/src/lib/processors/ (class ${className}).`,
              `Build with \`npx tsup\` in ${target}.`,
              'Register the exported module in your host app (`modules` input/prop, or engine.registerModule()).',
              'Publish with `npx qodalis login` (once) and `npx qodalis publish` (npm and the plugin store) when ready.',
          ];
    return {
        isError: false,
        text: [
            `${note}Created the ${plan.name} plugin in ${target}${plan.monorepo ? ` (web-cli monorepo at ${plan.monorepo})` : ''}.`,
            '',
            `Files (${files.length}):`,
            ...files.map((f) => `- ${f}`),
            '',
            'Next steps:',
            ...steps.map((s, i) => `${i + 1}. ${s}`),
            '',
            'Look up the APIs with qcli_api (ICliCommandProcessor, ICliExecutionContext, ICliModule) and the guide with qcli_docs_search.',
            '',
            `Output of \`${command}\`:`,
            tail(result.output),
        ].join('\n'),
    };
};
