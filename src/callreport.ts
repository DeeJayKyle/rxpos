// What happened in the last call, for "Copy report" on a call that failed. Steps, times and kinds of network route only:
// no names, numbers, addresses, passes or anything that was said.
import { isNative, isAndroid } from './platform.ts';
import { VERSION } from './update.ts';

let id = '', start = 0, lines: string[] = [];

export function newCallReport(callId: string, dir: 'in' | 'out', live: boolean) {
  // what was fetched just before (the call settings) belongs to this call too
  id = callId; start = Date.now(); lines = [`0.0 s ${dir === 'out' ? 'calling' : 'ringing here'}, live line ${live ? 'up' : 'down'}`];
}
export function callNote(text: string) {
  if (!id) return;
  const t = `${((Date.now() - start) / 1000).toFixed(1)} s ${text}`;
  if (lines.length < 80) lines.push(t);
}
export const callReport = () => [
  'RxPOS call report',
  `App: ${isAndroid ? 'Android' : isNative ? 'Windows' : 'web'} ${VERSION}`,
  `Started: ${start ? new Date(start).toISOString() : 'no call yet'}`,
  `Call: ${id.slice(0, 8)}`,
  ...lines,
].join('\n');
