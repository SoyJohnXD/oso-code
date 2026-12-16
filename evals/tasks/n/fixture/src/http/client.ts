export class UpstreamError extends Error {
  readonly service: string;
  readonly status: number | null;

  constructor(service: string, status: number | null, message: string) {
    super(`${service}: ${message}`);
    this.service = service;
    this.status = status;
  }
}

export type HttpClient = Readonly<{
  postJson: <Response>(path: string, body: unknown) => Promise<Response>;
}>;

type ClientOptions = Readonly<{
  service: string;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
}>;

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_RETRIES = 2;

export function createHttpClient(options: ClientOptions): HttpClient {
  const { service, baseUrl, apiKey, timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES, fetchImpl = fetch } = options;
  return {
    async postJson<Response>(path: string, body: unknown): Promise<Response> {
      for (let attempt = 0; ; attempt += 1) {
        const response = await send(fetchImpl, `${baseUrl}${path}`, apiKey, body, timeoutMs).catch((error: Error) => {
          if (attempt < retries) return null;
          throw new UpstreamError(service, null, error.message);
        });
        if (response === null || (response.status >= 500 && attempt < retries)) continue;
        if (!response.ok) throw new UpstreamError(service, response.status, await response.text());
        return (await response.json()) as Response;
      }
    },
  };
}

function send(fetchImpl: typeof fetch, url: string, apiKey: string, body: unknown, timeoutMs: number): Promise<globalThis.Response> {
  return fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}
