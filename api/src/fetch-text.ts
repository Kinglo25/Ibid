/** What a service answered, with the body read to its end. */
export type Answer = { status: number; ok: boolean; headers: Headers; text: string };

/** The silence allowed is counted in this many parts. */
const PARTS = 10;

/**
 * Fetches an address and reads the whole answer, giving up once nothing has arrived for
 * `timeoutMs`.
 *
 * `fetch` resolves when the headers come, and the body can stop coming after that. The limit
 * was lifted at the headers, so a download that stalled part-way never ended — and the
 * requests to EUR-Lex wait in one queue, so it held every lookup behind it, for everyone,
 * until the server was started again.
 *
 * The limit is on silence rather than on the whole: a long judgment is a megabyte, served
 * uncompressed, and one that is still arriving has not failed.
 *
 * And the silence is counted rather than timed. A process kept busy by another answer comes back
 * to its timers first and to its sockets after, so one timer that had run out meanwhile gave up on
 * an answer that was there to be read. Counted, the time it was busy is one part, however long.
 */
export async function fetchText(fetcher: typeof fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Answer> {
  const controller = new AbortController();
  let silent = 0;
  const timer = setInterval(() => {
    silent += 1;
    if (silent > PARTS) controller.abort();
  }, timeoutMs / PARTS);
  try {
    const response = await fetcher(url, { ...init, signal: controller.signal });
    silent = 0;
    const decoder = new TextDecoder();
    let text = '';
    const reader = response.body?.getReader();
    for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
      silent = 0;
      text += decoder.decode(part.value, { stream: true });
    }
    return { status: response.status, ok: response.ok, headers: response.headers, text: text + decoder.decode() };
  } finally {
    clearInterval(timer);
  }
}
