// Download links for the RxPOS apps (sign-in page, Devices and downloads): the Windows installer and the Android app of
// the newest release, from our own cloud (worker/appfiles.ts). Each release replaces them under these fixed names, so the
// links never change. Always the live cloud: a pharmacy's own hub does not hold the installers.
import { LIVE_CLOUD } from './cloud.ts';

export const WINDOWS_FILE = 'RxPOS-Setup.exe';
export const ANDROID_FILE = 'RxPOS-Android.apk';

/** Which device the browser runs on: 'windows' | 'android' | 'apple' (iPhone, iPad, Mac: no app yet) | 'other' */
export function deviceOf(ua = '') {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod|Macintosh|Mac OS X/i.test(ua)) return 'apple';
  if (/Windows/i.test(ua)) return 'windows';
  return 'other';
}

/** The two downloads: direct links to the newest release's files */
export function downloadLinks(): any {
  const one = (file: string, name: string) => ({ name, url: `${LIVE_CLOUD}/api/app/${file}`, direct: true });
  return { windows: one(WINDOWS_FILE, 'Windows'), android: one(ANDROID_FILE, 'Android') };
}
