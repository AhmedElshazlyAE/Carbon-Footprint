export const ICON_PATHS = {
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  laptop: '<path d="M5 5h14a1 1 0 0 1 1 1v9H4V6a1 1 0 0 1 1-1z"/><path d="M2 19h20"/>',
  ac: '<rect x="2" y="5" width="20" height="9" rx="2"/><path d="M6 10h12M8 18v2M12 17v4M16 18v2"/>',
  projector: '<rect x="2" y="7" width="20" height="10" rx="2"/><circle cx="15" cy="12" r="2.5"/><path d="M6 11h3M6 17v2M18 17v2"/>',
  chair: '<path d="M7 12V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v7"/><path d="M5 12h14v3H5zM7 15v6M17 15v6"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  mouse: '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 7v4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  truck: '<rect x="2" y="6" width="12" height="10" rx="1"/><path d="M14 9h4l3 3v4h-7V9z"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0V8zM12 18v3"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/>'
};

export function icon(name, size = 20, sw = 1.85) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name] || ICON_PATHS.leaf}</svg>`;
}

export function buildOfflineSvgUri(kind) {
  const svg = kind === "hero"
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 600"><rect width="480" height="600" fill="#11261D"/><rect y="390" width="480" height="210" fill="#0B1913"/><rect x="48" y="34" width="190" height="36" rx="6" fill="#DCE8E2"/><rect x="64" y="46" width="158" height="8" rx="2" fill="#2A4D3C"/><g fill="#1B3A2C" stroke="#22C58B" stroke-width="1.5"><rect x="70" y="250" width="120" height="90" rx="4"/><rect x="210" y="250" width="120" height="90" rx="4"/><rect x="350" y="250" width="100" height="90" rx="4"/></g><g fill="#0A1812"><rect x="92" y="268" width="76" height="50" rx="3"/><rect x="232" y="268" width="76" height="50" rx="3"/><rect x="368" y="268" width="68" height="50" rx="3"/></g><rect x="34" y="346" width="430" height="24" rx="4" fill="#5A7466"/><rect x="58" y="370" width="12" height="52" fill="#3F5A4C"/><rect x="430" y="370" width="12" height="52" fill="#3F5A4C"/><rect x="14" y="262" width="44" height="50" rx="3" fill="#2A2418" stroke="#A8761A" stroke-width="1.5"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220"><rect width="400" height="220" fill="#E3ECE7"/><rect width="400" height="44" fill="#F4F7F5"/><rect y="128" width="400" height="92" fill="#CFDDD5"/><rect x="10" y="48" width="28" height="76" fill="#8C5A3B"/><g fill="#6B7280"><rect x="20" y="136" width="122" height="72" rx="2"/><rect x="104" y="120" width="90" height="52" rx="2"/><rect x="242" y="162" width="154" height="56" rx="2"/><rect x="274" y="132" width="114" height="38" rx="2"/></g><g fill="#1E293B"><rect x="29.5" y="110" width="28" height="26" rx="2"/><rect x="76" y="117" width="33" height="31" rx="2"/><rect x="108" y="101" width="22" height="19" rx="2"/><rect x="150" y="104.5" width="26" height="18.5" rx="2"/><rect x="186" y="100" width="20" height="16" rx="2"/><rect x="258" y="141" width="55" height="35" rx="2"/><rect x="287" y="115.5" width="32" height="23.5" rx="2"/><rect x="353" y="120" width="38" height="25" rx="2"/><rect x="372" y="154" width="28" height="30" rx="2"/></g></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
