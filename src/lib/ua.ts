import { UAParser } from 'ua-parser-js';

export type UAInfo = { device: 'mobile' | 'tablet' | 'desktop'; browser: string; os: string };

export function parseUA(ua: string): UAInfo {
  const r = new UAParser(ua).getResult();
  const t = r.device.type;
  const device = t === 'mobile' ? 'mobile' : t === 'tablet' ? 'tablet' : 'desktop';
  const browser = (r.browser.name ?? 'Unknown').replace(/^Mobile /, '');
  const osName = r.os.name;
  const osMajor = osName === 'Windows' || osName === 'macOS' ? '' : (r.os.version?.split('.')[0] ?? '');
  const os = [osName, osMajor].filter(Boolean).join(' ') || 'Unknown';
  return { device, browser, os };
}
