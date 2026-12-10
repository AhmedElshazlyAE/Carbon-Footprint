const specs = new Map();

export function registerHairline(spec) {
  if (!spec || !spec.name) return;
  specs.set(spec.name, spec);
}

export function getHairline(name) {
  return specs.get(name) || null;
}

if (typeof window !== "undefined") {
  window.hairline = registerHairline;
}

