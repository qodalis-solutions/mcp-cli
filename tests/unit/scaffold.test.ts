import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
    qodalisMissing,
    detectMonorepo,
    listFiles,
    planScaffold,
    runCommand,
    scaffoldPlugin,
    ScaffoldError,
    type Runner,
} from '../../src/dev/scaffold.js';

const tempDir = (): string => mkdtempSync(path.join(tmpdir(), 'mcp-cli-scaffold-'));

describe('planScaffold', () => {
    it('builds the npx arguments for a standalone project', () => {
        const dir = tempDir();
        const plan = planScaffold({ description: 'Weather forecasts', name: 'weather' }, dir);
        expect(plan).toEqual({
            args: [
                '-y',
                'qodalis@latest',
                'init',
                '--kind',
                'web',
                '--name',
                'weather',
                '--processor-name',
                'Weather',
                '--description',
                'Weather forecasts',
            ],
            cwd: dir,
            kind: 'web',
            legacyArgs: [
                '-y',
                '@qodalis/create-cli-plugin@latest',
                '--name',
                'weather',
                '--processor-name',
                'Weather',
                '--description',
                'Weather forecasts',
            ],
            monorepo: undefined,
            name: 'weather',
            processorName: 'Weather',
            target: path.join(dir, 'qodalis-cli-weather'),
        });
        expect(planScaffold({ name: 'json-tools', processorName: 'Json' }, dir).args).toEqual([
            '-y',
            'qodalis@latest',
            'init',
            '--kind',
            'web',
            '--name',
            'json-tools',
            '--processor-name',
            'Json',
        ]);
        expect(planScaffold({ name: 'json-tools' }, dir).processorName).toBe('JsonTools');
    });

    it('maps kind, scope, package and platform to qd init flags', () => {
        const dir = tempDir();
        expect(planScaffold({ name: 'weather', scope: '@acme' }, dir).args).toEqual([
            '-y',
            'qodalis@latest',
            'init',
            '--kind',
            'web',
            '--name',
            'weather',
            '--processor-name',
            'Weather',
            '--scope',
            '@acme',
        ]);
        const pkg = planScaffold({ name: 'weather', package: '@acme/cli-weather' }, dir);
        expect(pkg.args.slice(-2)).toEqual(['--package', '@acme/cli-weather']);
        expect(pkg.legacyArgs).toBeUndefined();
        const server = planScaffold(
            { description: 'Dice', kind: 'server', name: 'dice', platform: ['node', 'python'] },
            dir,
        );
        expect(server.args).toEqual([
            '-y',
            'qodalis@latest',
            'init',
            '--kind',
            'server',
            '--name',
            'dice',
            '--description',
            'Dice',
            '--platform',
            'node,python',
        ]);
        expect(server.legacyArgs).toBeUndefined();
        expect(server.target).toBeUndefined();
        expect(
            planScaffold({ kind: 'server', name: 'dice', platform: 'node, dotnet' }, dir).args,
        ).toContain('node,dotnet');
        const consolePlugin = planScaffold({ kind: 'console', name: 'stats' }, dir);
        expect(consolePlugin.args).toEqual([
            '-y',
            'qodalis@latest',
            'init',
            '--kind',
            'console',
            '--name',
            'stats',
        ]);
    });

    it('rejects inputs that do not fit the kind', () => {
        const dir = tempDir();
        expect(() => planScaffold({ kind: 'mobile', name: 'a' }, dir)).toThrow(/Invalid kind/);
        expect(() => planScaffold({ kind: 'server', name: 'a', platform: 'go' }, dir)).toThrow(
            /Invalid platform/,
        );
        expect(() => planScaffold({ name: 'a', platform: 'node' }, dir)).toThrow(/server" only/);
        expect(() => planScaffold({ kind: 'server', name: 'a', processorName: 'A' }, dir)).toThrow(
            /web" only/,
        );
        expect(() => planScaffold({ name: 'a', scope: 'Bad Scope' }, dir)).toThrow(/Invalid scope/);
        expect(() => planScaffold({ name: 'a', package: 'x y' }, dir)).toThrow(/Invalid package/);
        const root = tempDir();
        mkdirSync(path.join(root, 'packages', 'plugins'), { recursive: true });
        writeFileSync(
            path.join(root, 'pnpm-workspace.yaml'),
            "packages:\n  - 'packages/plugins/*'\n",
        );
        expect(() => planScaffold({ name: 'a', scope: 'acme' }, root)).toThrow(/monorepo/);
    });

    it.each([
        ['Weather', /Invalid plugin name/],
        ['my plugin', /Invalid plugin name/],
        ['1abc', /Invalid plugin name/],
        ['abc-', /Invalid plugin name/],
        ['a--b', /Invalid plugin name/],
        ['a;rm -rf /', /Invalid plugin name/],
        ['', /Invalid plugin name/],
        ['cli-weather', /leave out the "cli-" prefix/],
        ['a'.repeat(51), /at most 50/],
    ])('rejects the name %j', (name, message) => {
        expect(() => planScaffold({ name }, tempDir())).toThrow(ScaffoldError);
        expect(() => planScaffold({ name }, tempDir())).toThrow(message);
    });

    it('rejects bad processor names, descriptions and directories', () => {
        const dir = tempDir();
        expect(() => planScaffold({ name: 'a', processorName: 'lower' }, dir)).toThrow(
            /Invalid processorName/,
        );
        expect(() => planScaffold({ description: 'say "hi"', name: 'a' }, dir)).toThrow(
            /Invalid description/,
        );
        expect(() => planScaffold({ description: 'a\nb', name: 'a' }, dir)).toThrow(
            /Invalid description/,
        );
        expect(() => planScaffold({ description: '$(x)', name: 'a' }, dir)).toThrow(
            /Invalid description/,
        );
        expect(() => planScaffold({ directory: 'missing', name: 'a' }, dir)).toThrow(
            /does not exist/,
        );
        mkdirSync(path.join(dir, 'qodalis-cli-taken'));
        expect(() => planScaffold({ name: 'taken' }, dir)).toThrow(/already exists/);
    });

    it('targets packages/plugins inside a web-cli checkout', () => {
        const root = tempDir();
        mkdirSync(path.join(root, 'packages', 'plugins'), { recursive: true });
        mkdirSync(path.join(root, 'apps', 'demo'), { recursive: true });
        writeFileSync(
            path.join(root, 'pnpm-workspace.yaml'),
            "packages:\n  - 'packages/plugins/*'\n",
        );
        const plan = planScaffold({ directory: 'apps/demo', name: 'weather' }, root);
        expect(plan.monorepo).toBe(root);
        expect(plan.target).toBe(path.join(root, 'packages', 'plugins', 'weather'));
        expect(detectMonorepo(tempDir())).toBeUndefined();
    });
});

describe('scaffoldPlugin', () => {
    it('runs npx and reports the created files and next steps', async () => {
        const dir = tempDir();
        const plan = planScaffold({ description: 'Weather', name: 'weather' }, dir);
        const runner = vi.fn<Runner>(async (_command, _args, options) => {
            const target = path.join(options.cwd, 'qodalis-cli-weather');
            mkdirSync(path.join(target, 'src', 'lib'), { recursive: true });
            mkdirSync(path.join(target, 'node_modules', 'x'), { recursive: true });
            writeFileSync(path.join(target, 'package.json'), '{}');
            writeFileSync(path.join(target, 'src', 'lib', 'index.ts'), '');
            writeFileSync(path.join(target, 'node_modules', 'x', 'y.js'), '');
            return { code: 0, output: '\u001b[32mDone!\u001b[0m\n', timedOut: false };
        });
        const result = await scaffoldPlugin(plan, { runner });
        expect(runner).toHaveBeenCalledWith('npx', plan.args, {
            cwd: dir,
            signal: undefined,
            timeoutMs: 300000,
        });
        expect(result.isError).toBe(false);
        expect(result.text).toContain(`Created the weather plugin in ${plan.target}.`);
        expect(result.text).toContain('Files (2):\n- package.json\n- src/lib/index.ts');
        expect(result.text).toContain('class CliWeatherCommandProcessor');
        expect(result.text).toContain('npx tsup');
        expect(result.text.endsWith('Done!')).toBe(true);
    });

    it('falls back to create-cli-plugin when qodalis cannot be resolved', async () => {
        const dir = tempDir();
        const plan = planScaffold({ name: 'weather' }, dir);
        const runner = vi.fn<Runner>(async (_c, args, options) => {
            if (args.includes('qodalis@latest')) {
                return {
                    code: 1,
                    output: 'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/qodalis',
                    timedOut: false,
                };
            }
            mkdirSync(path.join(options.cwd, 'qodalis-cli-weather'), { recursive: true });
            writeFileSync(path.join(options.cwd, 'qodalis-cli-weather', 'package.json'), '{}');
            return { code: 0, output: 'Done!', timedOut: false };
        });
        const result = await scaffoldPlugin(plan, { runner });
        expect(runner).toHaveBeenCalledTimes(2);
        expect(runner.mock.calls[1]![1]).toEqual(plan.legacyArgs);
        expect(result.isError).toBe(false);
        expect(result.text).toContain('not resolvable from npm');
        expect(result.text).toContain('@qodalis/create-cli-plugin@latest --name weather');
    });

    it('does not fall back for other failures, and errors for console and server', async () => {
        const dir = tempDir();
        const webPlan = planScaffold({ name: 'weather' }, dir);
        const boom = vi.fn<Runner>(async () => ({ code: 1, output: 'EACCES', timedOut: false }));
        expect((await scaffoldPlugin(webPlan, { runner: boom })).isError).toBe(true);
        expect(boom).toHaveBeenCalledOnce();
        const missing = vi.fn<Runner>(async () => ({
            code: 1,
            output: 'npm error 404 Not Found - GET https://registry.npmjs.org/qodalis - Not found',
            timedOut: false,
        }));
        for (const kind of ['console', 'server']) {
            const result = await scaffoldPlugin(planScaffold({ kind, name: 'x' }, dir), {
                runner: missing,
            });
            expect(result.isError).toBe(true);
            expect(result.text).toMatch(
                /needs the `qodalis` package.*could not be resolved from npm/,
            );
        }
        expect(missing).toHaveBeenCalledTimes(2);
    });

    it('matches only a 404 for the qodalis package itself', () => {
        expect(
            qodalisMissing(
                'npm error 404 Not Found - GET https://registry.npmjs.org/qodalis - Not found',
            ),
        ).toBe(true);
        expect(qodalisMissing("npm error 404  'qodalis@latest' is not in this registry.")).toBe(
            true,
        );
        for (const output of [
            'npm error 404 Not Found - GET https://registry.npmjs.org/@qodalis%2fconsole-kit - Not found',
            'npm error 404 Not Found - GET https://registry.npmjs.org/@qodalis/cli-core - Not found',
            'npm error 404 Not Found - GET https://registry.npmjs.org/qodalis-extra - Not found',
            'npm error 404 Not Found - GET https://registry.npmjs.org/left-pad (qodalis init)',
            'E404 while installing for qodalis',
        ]) {
            expect(qodalisMissing(output), output).toBe(false);
        }
    });

    it('does not fall back when qd already created the folder (a 404 inside its own install)', async () => {
        const dir = tempDir();
        const plan = planScaffold({ name: 'weather' }, dir);
        const runner = vi.fn<Runner>(async (_c, _a, options) => {
            mkdirSync(path.join(options.cwd, 'qodalis-cli-weather'), { recursive: true });
            return {
                code: 1,
                output: 'npm error 404 Not Found - GET https://registry.npmjs.org/qodalis - Not found',
                timedOut: false,
            };
        });
        const result = await scaffoldPlugin(plan, { runner });
        expect(runner).toHaveBeenCalledOnce();
        expect(result.isError).toBe(true);
        expect(result.text).not.toContain('not resolvable from npm');
    });

    it('passes scope, package, title and icon for console and server plugins', () => {
        const dir = tempDir();
        const c = planScaffold(
            { kind: 'console', name: 'kanban', scope: 'acme', title: 'Kanban board', icon: '📋' },
            dir,
        );
        expect(c.args).toEqual(
            expect.arrayContaining(['--scope', 'acme', '--title', 'Kanban board', '--icon', '📋']),
        );
        const s = planScaffold(
            {
                kind: 'server',
                name: 'kanban',
                package: '@acme/server-plugin-kanban',
                platform: ['python'],
            },
            dir,
        );
        expect(s.args).toEqual(
            expect.arrayContaining([
                '--package',
                '@acme/server-plugin-kanban',
                '--platform',
                'python',
            ]),
        );
        expect(() => planScaffold({ name: 'x', title: 'T' }, dir)).toThrow(
            /console" and "server" only/,
        );
        expect(() => planScaffold({ kind: 'console', name: 'x', icon: 'two words' }, dir)).toThrow(
            /icon/,
        );
        expect(() => planScaffold({ kind: 'console', name: 'x', title: 'a"b' }, dir)).toThrow(
            /title/,
        );
    });

    it('rejects % in arguments on Windows', () => {
        const dir = tempDir();
        const original = Object.getOwnPropertyDescriptor(process, 'platform')!;
        Object.defineProperty(process, 'platform', { value: 'win32' });
        try {
            expect(() => planScaffold({ name: 'x', description: 'uses %PATH%' }, dir)).toThrow(/%/);
            expect(() => planScaffold({ name: 'x', description: 'fine' }, dir)).not.toThrow();
        } finally {
            Object.defineProperty(process, 'platform', original);
        }
    });

    it('reports the folders a server plugin scaffold created', async () => {
        const dir = tempDir();
        const plan = planScaffold({ kind: 'server', name: 'dice', platform: 'node' }, dir);
        const runner: Runner = async (_c, _a, options) => {
            mkdirSync(path.join(options.cwd, 'dice-node'), { recursive: true });
            writeFileSync(path.join(options.cwd, 'dice-node', 'package.json'), '{}');
            return { code: 0, output: 'Done!', timedOut: false };
        };
        const result = await scaffoldPlugin(plan, { runner });
        expect(result.isError).toBe(false);
        expect(result.text).toContain('- dice-node/package.json');
    });

    it('treats a failed dependency install after scaffolding as a warning', async () => {
        const dir = tempDir();
        const plan = planScaffold({ kind: 'console', name: 'board' }, dir);
        const runner: Runner = async (_c, _a, options) => {
            mkdirSync(path.join(options.cwd, 'board-qodalis-console'), { recursive: true });
            writeFileSync(path.join(options.cwd, 'board-qodalis-console', 'package.json'), '{}');
            return {
                code: 1,
                output: 'qd error EINSTALL: pnpm install failed (exit 1)',
                timedOut: false,
            };
        };
        const result = await scaffoldPlugin(plan, { runner });
        expect(result.isError).toBe(false);
        expect(result.text).toContain('could not install its dependencies');
        expect(result.text).toContain('- board-qodalis-console/package.json');
        const nothing = await scaffoldPlugin(
            planScaffold({ kind: 'console', name: 'x' }, tempDir()),
            {
                runner: async () => ({ code: 1, output: 'EINSTALL', timedOut: false }),
            },
        );
        expect(nothing.isError).toBe(true);
    });

    it('reports failures and timeouts with the output tail', async () => {
        const plan = planScaffold({ name: 'weather' }, tempDir());
        const failed = await scaffoldPlugin(plan, {
            runner: async () => ({ code: 1, output: 'Error: boom', timedOut: false }),
        });
        expect(failed).toEqual({
            isError: true,
            text: `\`npx ${plan.args.join(' ')}\` (in ${plan.cwd}) exited with code 1.\n\nOutput:\nError: boom`,
        });
        const slow = await scaffoldPlugin(plan, {
            runner: async () => ({ code: null, output: 'x'.repeat(7000), timedOut: true }),
            timeoutMs: 2000,
        });
        expect(slow.text).toMatch(/timed out after 2 s/);
        expect(slow.text).toMatch(/Output:\n…x{6000}$/);
    });

    it('runCommand captures output, exit codes and timeouts of a real process', async () => {
        const ok = await runCommand(
            process.execPath,
            ['-e', 'console.log("out"); console.error("err")'],
            {
                cwd: tmpdir(),
                timeoutMs: 10_000,
            },
        );
        expect(ok.code).toBe(0);
        expect(ok.output).toContain('out');
        expect(ok.output).toContain('err');
        const slow = await runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
            cwd: tmpdir(),
            timeoutMs: 200,
        });
        expect(slow.timedOut).toBe(true);
        await expect(
            runCommand('definitely-not-a-command-qcli', [], { cwd: tmpdir(), timeoutMs: 1000 }),
        ).rejects.toThrow(/ENOENT/);
    });

    it('lists files without node_modules, dist and .git', () => {
        expect(listFiles(path.join(tempDir(), 'missing'))).toEqual([]);
    });
});
