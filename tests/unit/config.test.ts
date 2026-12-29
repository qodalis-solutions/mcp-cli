import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    applyEnvFile,
    ConfigError,
    describeConfig,
    findOldVariables,
    loadConfig,
    normalizeUrl,
    parseEnvFile,
} from '../../src/index.js';

describe('loadConfig', () => {
    it('applies the defaults', () => {
        expect(loadConfig({ QD_URL: 'http://localhost:8047' })).toEqual({
            auth: { kind: 'none' },
            connectionTimeoutMs: 8000,
            devTools: true,
            docsUrl: 'https://cli.qodalis.com/llms-full.txt',
            exclude: [],
            readOnly: false,
            requestTimeoutMs: 60000,
            tools: [],
            trustCert: false,
            url: 'http://localhost:8047',
        });
    });

    it('reads every setting', () => {
        const config = loadConfig({
            QD_URL: 'https://cli.example.com/base/',
            QD_TOKEN: 'qd_pat_x',
            QD_READ_ONLY: 'yes',
            QD_TOOLS: 'fs_*, server_info',
            QD_EXCLUDE: 'fs_delete',
            QD_CONNECTION_TIMEOUT: '2000',
            QD_REQUEST_TIMEOUT: '5000',
            QD_TRUST_CERT: '1',
            QD_DEV_TOOLS: 'off',
            QD_DOCS_URL: 'http://localhost:4300/llms-full.txt',
        });
        expect(config).toEqual({
            auth: { kind: 'token', token: 'qd_pat_x' },
            connectionTimeoutMs: 2000,
            devTools: false,
            docsUrl: 'http://localhost:4300/llms-full.txt',
            exclude: ['fs_delete'],
            readOnly: true,
            requestTimeoutMs: 5000,
            tools: ['fs_*', 'server_info'],
            trustCert: true,
            url: 'https://cli.example.com/base',
        });
    });

    it('does not read the QODALIS_CLI_ alias', () => {
        expect(loadConfig({ QD_URL: 'http://a', QODALIS_CLI_URL: 'http://b' }).url).toBe(
            'http://a',
        );
    });

    it('reads user and password', () => {
        expect(loadConfig({ QD_URL: 'http://a', QD_USER: 'root', QD_PASSWORD: 'pw' }).auth).toEqual(
            { kind: 'password', password: 'pw', user: 'root' },
        );
    });

    it('runs in developer mode without QD_URL', () => {
        expect(loadConfig({})).toMatchObject({
            auth: { kind: 'none' },
            devTools: true,
            url: undefined,
        });
        expect(describeConfig(loadConfig({ QD_READ_ONLY: 'true' }))).toBe(
            'developer mode (plugin-development tools only; read-only tools)',
        );
    });

    it.each([
        [{ QD_DEV_TOOLS: 'false' }, /Nothing to serve: set QD_URL/],
        [{ QD_DEV_TOOLS: 'sometimes' }, /QD_DEV_TOOLS must be a boolean/],
        [{ QD_DOCS_URL: 'file:///etc/passwd' }, /QD_DOCS_URL must be an http\(s\) URL/],
        [{ QD_URL: 'ftp://x' }, /http\(s\) URL/],
        [{ QD_URL: 'not a url' }, /http\(s\) URL/],
        [{ QD_URL: 'http://a', QD_TOKEN: 't', QD_USER: 'u' }, /not both/],
        [{ QD_URL: 'http://a', QD_USER: 'u' }, /must be set together/],
        [{ QD_URL: 'http://a', QD_PASSWORD: 'p' }, /must be set together/],
        [{ QD_URL: 'http://a', QD_READ_ONLY: 'maybe' }, /QD_READ_ONLY must be a boolean/],
        [{ QD_URL: 'http://a', QD_REQUEST_TIMEOUT: '0' }, /positive integer/],
        [{ QD_URL: 'http://a', QD_CONNECTION_TIMEOUT: '1.5' }, /positive integer/],
    ])('rejects invalid settings %#', (env, message) => {
        expect(() => loadConfig(env)).toThrow(ConfigError);
        expect(() => loadConfig(env)).toThrow(message);
    });

    it('normalizes pasted endpoint URLs', () => {
        expect(normalizeUrl('http://Host:8047/api/qd/mcp/')).toBe('http://host:8047');
    });

    it('describes the config without secrets', () => {
        const token = describeConfig(loadConfig({ QD_URL: 'http://a', QD_TOKEN: 'SECRET' }));
        const password = describeConfig(
            loadConfig({
                QD_URL: 'http://a',
                QD_USER: 'root',
                QD_PASSWORD: 'SECRET',
                QD_READ_ONLY: 'true',
                QD_TOOLS: 'fs_*',
                QD_EXCLUDE: 'fs_delete',
            }),
        );
        expect(token).toBe('http://a (token auth; all tools) + plugin-development tools');
        expect(password).toBe(
            'http://a (signs in as root; read-only tools, allow fs_*, exclude fs_delete) + plugin-development tools',
        );
        expect(describeConfig(loadConfig({ QD_DEV_TOOLS: 'false', QD_URL: 'http://a' }))).toBe(
            'http://a (no auth; all tools)',
        );
        expect(token + password).not.toContain('SECRET');
    });
});

describe('env file', () => {
    it('parses KEY=value lines, quotes, comments and export', () => {
        expect(
            parseEnvFile(
                '# comment\nexport QD_URL=http://a\nQD_TOKEN="qd pat\\tx" \nQD_TOOLS=fs_* # inline\nQD_USER=\'root\'\nnot a line\n',
            ),
        ).toEqual({
            QD_TOKEN: 'qd pat\tx',
            QD_TOOLS: 'fs_*',
            QD_URL: 'http://a',
            QD_USER: 'root',
        });
    });

    it('loads a file without overriding variables that are set', () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'mcp-cli-'));
        const file = path.join(dir, '.env');
        writeFileSync(file, 'QD_URL=http://from-file\nQD_TOKEN=from-file\n');
        const env: Record<string, string | undefined> = { QD_TOKEN: 'from-env' };
        applyEnvFile(file, env);
        expect(env).toEqual({ QD_TOKEN: 'from-env', QD_URL: 'http://from-file' });
        expect(loadConfig(env).auth).toEqual({ kind: 'token', token: 'from-env' });
        expect(() => applyEnvFile(path.join(dir, 'missing'), env)).toThrow(
            /Could not read env file/,
        );
    });
});

describe('findOldVariables', () => {
    it('names the new variable for every old one that is set', () => {
        expect(
            findOldVariables({
                QCLI_ENV_FILE: '.env',
                QCLI_TOKEN: 'qcli_pat_x',
                QCLI_URL: 'http://localhost:8047',
                QD_URL: 'http://localhost:8047',
            }),
        ).toEqual([
            'QCLI_URL is no longer read; set QD_URL',
            'QCLI_TOKEN is no longer read; set QD_TOKEN',
            'QCLI_ENV_FILE is no longer read; set QD_ENV_FILE',
        ]);
    });

    it('refuses the QODALIS_CLI_ alias the same way', () => {
        expect(findOldVariables({ QODALIS_CLI_URL: 'http://a', QODALIS_CLI_TOKEN: 't' })).toEqual([
            'QODALIS_CLI_URL is no longer read; set QD_URL',
            'QODALIS_CLI_TOKEN is no longer read; set QD_TOKEN',
        ]);
    });

    it('lists all 13 variables and ignores unrelated ones', () => {
        const all = Object.fromEntries(
            [
                'URL',
                'TOKEN',
                'USER',
                'PASSWORD',
                'TOOLS',
                'EXCLUDE',
                'READ_ONLY',
                'DEV_TOOLS',
                'DOCS_URL',
                'CONNECTION_TIMEOUT',
                'REQUEST_TIMEOUT',
                'TRUST_CERT',
                'ENV_FILE',
            ].map((suffix) => [`QCLI_${suffix}`, '1']),
        );
        expect(findOldVariables(all)).toHaveLength(13);
        expect(findOldVariables({ QCLI_OTHER: '1', QD_URL: 'http://localhost:8047' })).toEqual([]);
    });
});
