/**
 * Bot / automation filter. Combines the maintained `isbot` list with
 * extra rules for link-preview bots, uptime monitors and headless browsers.
 * (Most non-JS bots never reach us anyway: tracking needs a JS beacon, and
 * a visit alert also needs the page to have been visible for >= 3 s.)
 */
import { isbot } from 'isbot';

const EXTRA: RegExp[] = [
  /headless/i, /phantomjs/i, /puppeteer/i, /playwright/i, /selenium/i, /webdriver/i, /lighthouse/i,
  /pagespeed/i, /gtmetrix/i, /pingdom/i, /uptime/i, /statuscake/i, /better-?uptime/i,
  /site24x7/i, /monitor/i, /checkly/i, /freshping/i, /hetrix/i,
  /linkedinbot/i, /slackbot/i, /slack-imgproxy/i, /twitterbot/i, /facebookexternalhit/i, /facebot/i,
  /whatsapp/i, /telegrambot/i, /discordbot/i, /skypeuripreview/i, /embedly/i, /redditbot/i,
  /pinterest/i, /vkshare/i, /applebot/i, /bingpreview/i, /google-inspectiontool/i, /googleother/i,
  /preview/i, /crawler/i, /spider/i, /scrapy/i, /python-requests/i, /python-urllib/i, /curl\//i,
  /wget/i, /httpclient/i, /okhttp/i, /go-http-client/i, /axios/i, /node-fetch/i, /undici/i,
  /postman/i, /insomnia/i, /^java\//i, /libwww/i,
];

export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua || ua.length < 20 || ua.length > 1000) return true;
  if (!ua.startsWith('Mozilla/5.0 ')) return true; // every real modern browser sends this prefix
  if (isbot(ua)) return true;
  return EXTRA.some((re) => re.test(ua));
}

/** Cloudflare's verified-bot flag is only populated on paid plans; use it when present. */
export function isVerifiedBot(cf: unknown): boolean {
  const c = cf as { botManagement?: { verifiedBot?: boolean } } | undefined;
  return c?.botManagement?.verifiedBot === true;
}
