// Inline control symbols use a shared 24px stroke grid.
const paths = {
  chevron: '<path d="m6 9 6 6 6-6"/>',
  github: '<path d="M9 19c-4.5 1.5-4.5-2.5-6-3m12 6v-3.9c0-1 .1-1.4-.5-2 3-.3 6-1.5 6-6.5a5 5 0 0 0-1.3-3.5c.1-.4.6-1.8-.2-3.6 0 0-1.1-.4-3.7 1.3a13 13 0 0 0-6.6 0C6.1 2.1 5 2.5 5 2.5c-.8 1.8-.3 3.2-.2 3.6a5 5 0 0 0-1.3 3.5c0 5 3 6.2 6 6.5-.6.6-.6 1.2-.5 2V22"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z"/>',
  map: '<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16M15 5v16"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  locate: '<path d="m3 11 17-7-7 17-2.4-7.6L3 11Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18h8a3 3 0 1 0 0-6h-9a3 3 0 1 1 0-6h8"/>',
  pointer: '<path d="m4 4 6 16 2.5-7.5L20 10 4 4Z"/>',
  track: '<rect x="2.5" y="5" width="19" height="14" rx="7"/><rect x="6" y="8.5" width="12" height="7" rx="3.5"/>',
  pencil: '<path d="m13.5 6.5 4 4M4 20l4-.9L20 7a2.8 2.8 0 0 0-4-4L4.9 15 4 20Z"/>',
  undo: '<path d="m8 5-5 5 5 5M3 10h11a5 5 0 0 1 0 10h-3"/>',
  trash: '<path d="M4 7h16m-14 0 1 14h10l1-14M9 7V4h6v3m-5 4v6m4-6v6"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  download: '<path d="M12 4v12m-5-5 5 5 5-5M4 17v3h16v-3"/>',
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.4"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.4"/><path d="M11 18h2"/>',
  play: '<path d="m8 5 11 7-11 7V5Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.8"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  refresh: '<path d="M20 9a8 8 0 1 0 .1 6M20 4v5h-5"/>',
};

export function icon(element, name) {
  element.setAttribute("aria-hidden", "true");
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
