import type { AuthConfig } from './config.js';

export type FailureKind =
    'auth' | 'forbidden' | 'http' | 'login' | 'not-enabled' | 'timeout' | 'unreachable';

/** A remote failure turned into one sentence that tells the user what to do. */
export class RemoteError extends Error {
    constructor(
        readonly kind: FailureKind,
        message: string,
        options?: ErrorOptions,
    ) {
        super(message, options);
        this.name = 'RemoteError';
    }
}

/** Connection-level error codes: the request never reached (or never left) the server. */
const RETRYABLE_CODES = new Set([
    'ECONNREFUSED',
    'ECONNRESET',
    'EPIPE',
    'ENOTFOUND',
    'EAI_AGAIN',
    'EHOSTUNREACH',
    'ENETUNREACH',
    'ENETDOWN',
    'UND_ERR_SOCKET',
    'UND_ERR_CLOSED',
]);
/** Not retried: the host did not answer within QD_CONNECTION_TIMEOUT, retrying doubles the wait. */
const CONNECT_TIMEOUT_CODES = new Set(['UND_ERR_CONNECT_TIMEOUT', 'ETIMEDOUT']);

/** The first `code` found on the error, its `cause` chain or an AggregateError's members. */
export const networkCode = (error: unknown, depth = 0): string | undefined => {
    if (!error || typeof error !== 'object' || depth > 5) {
        return undefined;
    }
    const code = (error as { code?: unknown }).code;
    if (
        typeof code === 'string' &&
        (RETRYABLE_CODES.has(code) || CONNECT_TIMEOUT_CODES.has(code))
    ) {
        return code;
    }
    const nested = (error as { errors?: unknown[] }).errors;
    for (const inner of Array.isArray(nested) ? nested : []) {
        const found = networkCode(inner, depth + 1);
        if (found) {
            return found;
        }
    }
    return networkCode((error as { cause?: unknown }).cause, depth + 1);
};

/** Connection refused/reset, DNS failure, socket closed: safe to retry once on a fresh connection. */
export const isRetryableNetworkError = (error: unknown): boolean => {
    const code = networkCode(error);
    return code !== undefined && RETRYABLE_CODES.has(code);
};

const isNetworkError = (error: unknown): boolean =>
    networkCode(error) !== undefined ||
    (error instanceof TypeError && /fetch failed|network/i.test(error.message));

const isTimeout = (error: unknown): boolean => {
    const name = (error as { name?: unknown })?.name;
    const code = (error as { code?: unknown })?.code;
    return (
        name === 'TimeoutError' ||
        code === 'REQUEST_TIMEOUT' ||
        /timed? ?out/i.test(String((error as Error)?.message))
    );
};

/** HTTP status of an SDK HTTP error (`SdkHttpError.status`) or a plain `{ status }`. */
export const httpStatus = (error: unknown): number | undefined => {
    const status = (error as { status?: unknown })?.status;
    return typeof status === 'number' && status >= 400 ? status : undefined;
};

/** `{"error":"…"}` (or detail/message) from the HTTP body the SDK attached. */
const serverDetail = (error: unknown): string | undefined => {
    const data = (error as { data?: { text?: unknown } })?.data;
    const text = typeof data?.text === 'string' ? data.text : (error as Error)?.message;
    const json = typeof text === 'string' ? text.slice(Math.max(0, text.indexOf('{'))) : '';
    try {
        const body = JSON.parse(json) as Record<string, unknown>;
        const detail = body['error'] ?? body['detail'] ?? body['message'];
        return typeof detail === 'string' ? detail.slice(0, 300) : undefined;
    } catch {
        return undefined;
    }
};

export type ClassifyContext = {
    auth: AuthConfig['kind'];
    requestTimeoutMs: number;
    connectionTimeoutMs: number;
    url: string;
};

/** Map a transport / HTTP failure to a {@link RemoteError} with an actionable message. */
export const classify = (error: unknown, ctx: ClassifyContext): RemoteError => {
    if (error instanceof RemoteError) {
        return error;
    }
    const status = httpStatus(error);
    const detail = serverDetail(error);
    const options = { cause: error };
    if (status === 401) {
        const advice =
            ctx.auth === 'token'
                ? 'QD_TOKEN is wrong, expired or revoked. Create a new token (`token create claude` in the web CLI) and update QD_TOKEN.'
                : ctx.auth === 'password'
                  ? 'the session was rejected even after signing in again. Check that the account is enabled.'
                  : 'the server requires authentication. Set QD_TOKEN, or QD_USER and QD_PASSWORD.';
        return new RemoteError(
            'auth',
            `${ctx.url} answered 401 (not authenticated): ${advice}`,
            options,
        );
    }
    if (status === 403) {
        return new RemoteError(
            'forbidden',
            `${ctx.url} answered 403${detail ? ` (${detail})` : ''}: the account needs the commands:execute permission, or the server rejected the request origin.`,
            options,
        );
    }
    if (status === 404 || status === 405) {
        return new RemoteError(
            'not-enabled',
            `MCP is not enabled on this server (enable the mcp option): ${status} from ${ctx.url}/api/qd/mcp.`,
            options,
        );
    }
    if (status !== undefined) {
        return new RemoteError(
            'http',
            `${ctx.url} answered ${status}${detail ? `: ${detail}` : ''}.`,
            options,
        );
    }
    const code = networkCode(error);
    if (code && CONNECT_TIMEOUT_CODES.has(code)) {
        return new RemoteError(
            'unreachable',
            `Cannot reach ${ctx.url} (no answer within ${ctx.connectionTimeoutMs} ms). Check QD_URL / VPN.`,
            options,
        );
    }
    if (isNetworkError(error)) {
        const reason = code ?? (error as Error).message;
        return new RemoteError(
            'unreachable',
            `Cannot reach ${ctx.url} (${reason}). Check QD_URL / VPN.`,
            options,
        );
    }
    if (isTimeout(error)) {
        return new RemoteError(
            'timeout',
            `${ctx.url} did not answer within ${ctx.requestTimeoutMs} ms (QD_REQUEST_TIMEOUT).`,
            options,
        );
    }
    return new RemoteError(
        'http',
        `${ctx.url}: ${(error as Error)?.message ?? String(error)}`,
        options,
    );
};

/** What the person is told when the server answers under the 3.0 names only. */
export const OLD_SERVER_MESSAGE =
    'This server is older than 3.1 (it serves MCP at /api/qcli/mcp, not /api/qd/mcp). Upgrade the server, or use @qodalis/mcp-cli 0.3.';

/** The one request made to a server that does not know `/api/qd/mcp`, to tell "too old" from "MCP off". */
const OLD_VERSIONS_PATH = '/api/qcli/versions';

type ProbeFetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ status: number }>;

/**
 * Like {@link classify}, but a 404 from `/api/qd/mcp` is checked once against the 3.0 version
 * endpoint: a server that answers there (200, or 401 when it needs a sign-in) is older than 3.1
 * and must be upgraded; otherwise MCP is simply not enabled. Nothing else is asked of an old server.
 */
export const classifyWithProbe = async (
    error: unknown,
    ctx: ClassifyContext,
    fetchFn: ProbeFetch,
): Promise<RemoteError> => {
    const classified = classify(error, ctx);
    if (classified.kind !== 'not-enabled' || httpStatus(error) !== 404) {
        return classified;
    }
    try {
        const response = await fetchFn(`${ctx.url}${OLD_VERSIONS_PATH}`, {
            signal: AbortSignal.timeout(ctx.connectionTimeoutMs),
        });
        if (response.status === 200 || response.status === 401) {
            return new RemoteError('not-enabled', OLD_SERVER_MESSAGE, { cause: error });
        }
    } catch {
        // unreachable or no answer: keep "MCP is not enabled"
    }
    return classified;
};
