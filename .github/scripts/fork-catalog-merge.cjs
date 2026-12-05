const { isDeepStrictEqual } = require("node:util");

// Catalog ordering is generated; compare messages by hash instead of adjacent lines.
function mergeCatalog(base, fork, upstream) {
  const result = {};
  const conflicts = [];
  for (const key of new Set([
    ...Object.keys(upstream),
    ...Object.keys(fork),
    ...Object.keys(base),
  ])) {
    const previous = base[key];
    const ours = fork[key];
    const theirs = upstream[key];
    let value;
    if (isDeepStrictEqual(ours, previous)) value = theirs;
    else if (isDeepStrictEqual(theirs, previous) || isDeepStrictEqual(ours, theirs)) value = ours;
    else {
      conflicts.push(key);
      continue;
    }
    if (value !== undefined) result[key] = value;
  }
  return { catalog: result, conflicts };
}

function formatMergedCatalog(catalog, forkSource, upstreamSource) {
  if (isDeepStrictEqual(JSON.parse(forkSource), catalog)) return forkSource;
  if (isDeepStrictEqual(JSON.parse(upstreamSource), catalog)) return upstreamSource;
  const entries = new Map();
  for (const source of [forkSource, upstreamSource]) {
    const matches = [...source.matchAll(/^  ("(?:[^"\\]|\\.)+"): /gm)];
    for (let index = 0; index < matches.length; index++) {
      const match = matches[index];
      const end = matches[index + 1]?.index ?? source.lastIndexOf("}");
      const text = source.slice(match.index, end).trimEnd().replace(/,$/, "");
      const key = JSON.parse(match[1]);
      const value = JSON.parse(`{${text}}`)[key];
      if (isDeepStrictEqual(value, catalog[key])) entries.set(key, text);
    }
  }
  const text = `{\n${Object.keys(catalog)
    .map((key) => entries.get(key) ?? `  ${JSON.stringify(key)}: ${JSON.stringify(catalog[key])}`)
    .join(",\n")}\n}\n`;
  if (!isDeepStrictEqual(JSON.parse(text), catalog))
    throw new Error("Cannot preserve catalog formatting");
  return text;
}

module.exports = { mergeCatalog, formatMergedCatalog };
