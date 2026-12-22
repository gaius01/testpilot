/** Short, readable label for a ticket link, e.g. "SHOP-142" from a Jira URL or "trello.com" otherwise. */
export function ticketLabel(url: string): string {
  try {
    const u = new URL(url.trim());
    const key = /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(u.pathname + u.search);
    if (key) return key[1];
    const gh = /\/(issues|pull)\/(\d+)/.exec(u.pathname);
    if (gh) return `#${gh[2]}`;
    return u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
