export default function create(plugBindings) {
// The Jira inbox picks an issue key from a space's name, branch or tab names.
// The Obsidian tab opens the card for the same key, so the rule is copied here
// (a mod cannot import another mod). scripts/check-engines.mjs compares both
// implementations; keep them in step.
const ISSUE_RE = /\b([A-Z][A-Z0-9_]*-\d+)\b/i;

function ticketForLabels(labels) {
  for (const label of labels) {
    const match = String(label ?? "").match(ISSUE_RE);
    if (match) return match[1].toUpperCase();
  }
  return null;
}

// The space's own name wins (a person renames a space to its ticket); its
// branch, the live repository branch and the tab names follow.
function ticketForSpace(space, branch = null) {
  return ticketForLabels([space?.name, space?.branch, branch, ...(space?.tabs ?? []).map(tab => tab.name)]);
}

// A card is named after its ticket: `DZ-4382.md`, `DZ-4382 title.md`,
// `DZ-4382 - title.md` or `DZ-4382_title.md`. An exact name wins.
function rank(stem, key) {
  const name = stem.toLowerCase();
  if (name === key) return 3;
  if (name.startsWith(`${key} `) || name.startsWith(`${key}-`) || name.startsWith(`${key}_`) || name.startsWith(`${key}.`)) return 2;
  // "Title (KEY)" and "2025 KEY title" still belong to the ticket. An
  // underscore keeps another project's key (TEAM_DZ-4382) from matching DZ-4382.
  if (new RegExp(`(^|[^a-z0-9_])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9_]|$)`, "i").test(stem)) return 1;
  return 0;
}

function cardMatchesTicket(stem, ticket) {
  return !!ticket && rank(String(stem ?? ""), ticket.toLowerCase()) > 0;
}

// The best card path for a ticket, or null. `cards` are { path, stem }.
function cardForTicket(cards, ticket) {
  if (!ticket) return null;
  const key = ticket.toLowerCase();
  let best = null;
  for (const card of cards) {
    const score = rank(card.stem, key);
    if (!score) continue;
    if (!best || score > best.score || (score === best.score && card.path.toLowerCase() < best.card.path.toLowerCase())) {
      best = { card, score };
    }
  }
  return best?.card.path ?? null;
}

return { ISSUE_RE: ISSUE_RE, ticketForLabels: ticketForLabels, ticketForSpace: ticketForSpace, cardMatchesTicket: cardMatchesTicket, cardForTicket: cardForTicket };
}
