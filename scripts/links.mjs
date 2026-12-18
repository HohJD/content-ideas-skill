export function videoReference(raw) {
  try {
    const url = new URL(raw.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (["instagram.com", "www.instagram.com"].includes(url.hostname)) {
      const post = url.pathname.match(/^\/(?:[\w.]+\/)?(reels?|p)\/([\w-]+)\/?$/);
      if (post) return { platform: "instagram", url: `https://www.instagram.com/${post[1] === "reels" ? "reel" : post[1]}/${post[2]}/` };
    }
    if (["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(url.hostname)) {
      const post = url.pathname.match(/^\/@[\w.]+\/(video|photo)\/\d+\/?$/);
      if (post) return { platform: "tiktok", url: `https://www.tiktok.com${post[0].replace(/\/$/, "")}` };
    }
  } catch {
    return null;
  }
  return null;
}
