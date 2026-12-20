// functions/_lib/client-info.js
// A coarse "which browser and operating system" from the User-Agent the extension's request already carries.
// Only a family and a major version are kept (for example "Chrome 131" and "Windows"), never the full string.
// Brave hides itself and shows up as Chrome; that is expected.
export function clientInfo(ua) {
  const s = typeof ua === "string" ? ua.slice(0, 400) : "";
  let os = "Other";
  if (/Android/i.test(s)) os = "Android";
  else if (/CrOS/i.test(s)) os = "ChromeOS";
  else if (/Windows NT/i.test(s)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(s)) os = "macOS";
  else if (/Linux|X11/i.test(s)) os = "Linux";
  let browser = "Other";
  const pick = (re, name) => { const m = s.match(re); return m ? name + " " + m[1] : ""; };
  browser = pick(/\bEdg(?:e|A|iOS)?\/(\d+)/, "Edge") || pick(/\bOPR\/(\d+)/, "Opera") || pick(/\bVivaldi\/(\d+)/, "Vivaldi")
    || pick(/\bYaBrowser\/(\d+)/, "Yandex") || pick(/\bSamsungBrowser\/(\d+)/, "Samsung Internet") || pick(/\b(?:Chrome|Chromium)\/(\d+)/, "Chrome")
    || pick(/\bFirefox\/(\d+)/, "Firefox") || "Other";
  return { os, browser };
}
