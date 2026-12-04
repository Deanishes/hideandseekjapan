// Anonymous usage counts with Umami Cloud (no cookies, nothing personal). The script in index.html only
// reports on hideandseekjapan.com (data-domains), so local builds and the browser tests send nothing.
// Event data stays small: a mode, a result, a medal, a few counts. Never names, notes or stations.
type Data = Record<string, string | number | boolean>;

export function track(name: string, data?: Data): void {
  try {
    const u = (window as unknown as { umami?: { track: (n: string, d?: Data) => void } }).umami;
    u?.track(name, data);
  } catch { /* analytics must never break the game */ }
}
