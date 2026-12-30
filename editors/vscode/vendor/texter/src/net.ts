/**
 * Requests to the internet that always come to an end. With the debugger of VS Code at the extension (F5), requests
 * neither answer nor fail, not even at a timeout given to them: so the time is kept here. Without it (Ctrl+F5) they work.
 */
import * as https from 'node:https';

export interface Answer { status: number; text: string }
type Way = (url: string, body: string | undefined, stop: AbortSignal) => Promise<Answer>;

const byHttps: Way = (url, body, stop) => new Promise((resolve, reject) => {
  const headers = { 'user-agent': 'datapack-texter', ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }) };
  const request = https.request(url, { method: body === undefined ? 'GET' : 'POST', headers }, (response) => {
    const parts: Buffer[] = [];
    response.on('data', (x: Buffer) => parts.push(x));
    response.on('end', () => resolve({ status: response.statusCode ?? 0, text: Buffer.concat(parts).toString('utf8') }));
    response.on('error', reject);
  });
  request.on('error', reject);
  stop.addEventListener('abort', () => request.destroy());
  request.end(body);
});
const byFetch: Way = async (url, body, stop) => {
  const r = await fetch(url, { signal: stop, ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body }) });
  return { status: r.status, text: await r.text() };
};

/** Fails at the end of the time whatever the way does. */
export function inTime<T>(work: (stop: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const stop = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`no answer in ${ms} ms`)); stop.abort(); }, ms);
    work(stop.signal).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** The text at an address; by the other way when the first fails. */
export async function get(url: string, ms = 8000): Promise<Answer> {
  try { return await inTime((stop) => byHttps(url, undefined, stop), ms); } catch { return inTime((stop) => byFetch(url, undefined, stop), ms); }
}
