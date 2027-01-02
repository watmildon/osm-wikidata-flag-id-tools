// Aggregates the dataset's Wikidata-quality signals into one consolidated
// view. Sections:
//   1. "Missing flag entity" — subjects (cities, organisations) that have
//      a P41 flag image on the subject's own entity but no dedicated
//      "flag of X" entity exists. Fix: create the flag entity on Wikidata.
//   2. "Not classified as a flag" — non-flag-qids.json minus the entries
//      already covered by review.json's P163 suggestions. Fix could be on
//      either side: edit Wikidata to add P31, or retag the OSM elements
//      (the wrong QID was used) — both buttons offered.
//   3. "Missing image" — flags.json records where file===null. Fix: add P18
//      on Wikidata.
//   4. "Colors" — diff between flags.json `wdColors` (raw from P462) and
//      `colors` (curated, post-override). Three sub-buckets.

// Mirror render.js's swatch palette. Kept in sync by hand because a shared
// module would couple two otherwise-independent entry points.
const COLOR_SWATCHES = {
  red: "#dc2626", white: "#ffffff", blue: "#1d4ed8", darkblue: "#1e2a5e",
  lightblue: "#7dd3fc", green: "#16a34a", yellow: "#facc15",
  black: "#111827", orange: "#ea580c", brown: "#92400e", tan: "#d9bc8c", purple: "#7e22ce",
  pink: "#ec4899", gray: "#9ca3af",
};

function wdUrl(qid) {
  return `https://www.wikidata.org/wiki/${qid}`;
}

function thumbUrl(qid) {
  return `flags/thumb/${qid}.png`;
}

// Overpass-turbo URL that finds every OSM element with flag:wikidata=qid,
// including semicolon-joined values like "Q30;Q1439". Same query review.js
// and app.js use; duplicated here to keep these pages independently loadable.
function overpassTurboUrl(qid) {
  const query = `[out:json][timeout:60];
nwr["flag:wikidata"~"(^|;)${qid}(;|$)"];
out center meta;`;
  return `https://overpass-turbo.eu/?Q=${encodeURIComponent(query)}&R`;
}

// Sort by count desc — most-impactful first. Stable for ties.
function byCountDesc(a, b) {
  return (b.count ?? 0) - (a.count ?? 0);
}

// Renders a list of color slugs as inline swatches with the slug name. Returns
// a DocumentFragment so the caller can append directly to a <td>.
function renderSwatches(slugs) {
  const frag = document.createDocumentFragment();
  if (!slugs?.length) {
    const none = document.createElement("span");
    none.className = "muted";
    none.textContent = "(none)";
    frag.appendChild(none);
    return frag;
  }
  for (const s of slugs) {
    const chip = document.createElement("span");
    chip.className = "color-swatch-chip";
    const dot = document.createElement("span");
    dot.className = "color-swatch-dot";
    dot.style.background = COLOR_SWATCHES[s] ?? "transparent";
    chip.appendChild(dot);
    chip.appendChild(document.createTextNode(s));
    frag.appendChild(chip);
  }
  return frag;
}

// Compact "flag column" cell: thumbnail + QID + label. Reused by every
// section table so the visual rhythm matches.
function flagCell(f) {
  const td = document.createElement("td");
  td.className = "suggested-cell";
  const img = document.createElement("img");
  img.src = thumbUrl(f.qid);
  img.alt = "";
  img.loading = "lazy";
  img.className = "review-thumb";
  img.onerror = () => { img.src = "flags/placeholder.svg"; };
  td.appendChild(img);
  const text = document.createElement("div");
  const link = document.createElement("a");
  link.href = wdUrl(f.qid);
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = f.qid;
  text.appendChild(link);
  text.appendChild(document.createElement("br"));
  const name = document.createElement("span");
  name.className = "muted";
  name.textContent = f.flagName ?? f.name;
  text.appendChild(name);
  td.appendChild(text);
  return td;
}

function wdEditCell(qid, tooltip = "Edit on Wikidata") {
  return actionsCell([{ href: wdUrl(qid), title: tooltip, icon: ICON_WIKIDATA }]);
}

// Inline SVG icons for the compact fix-action buttons. External-arrow for
// Wikidata (opens off-site); pencil for the local curator. Keeping them inline
// avoids an HTTP fetch per icon and lets them inherit currentColor.
const ICON_WIKIDATA =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M6 2H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V10"/>' +
  '<path d="M9 2h5v5"/><path d="M14 2 7 9"/></svg>';
const ICON_PENCIL =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="m11 2 3 3-8 8H3v-3z"/></svg>';
const ICON_MAP_PIN =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M8 14s5-4.5 5-8.5a5 5 0 0 0-10 0C3 9.5 8 14 8 14z"/>' +
  '<circle cx="8" cy="5.5" r="1.75"/></svg>';
const ICON_PLUS =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M8 3v10M3 8h10"/></svg>';

// Multi-button cell. Each action is { href, title, icon, newTab? }. Used
// anywhere a row offers more than one fix path. Buttons live inside a
// wrapper div so the <td> stays a real table-cell and aligns with the row
// (display:flex on the <td> itself breaks vertical alignment).
function actionsCell(actions) {
  const td = document.createElement("td");
  td.className = "fix-actions";
  const inner = document.createElement("div");
  inner.className = "fix-actions-inner";
  for (const a of actions) {
    const link = document.createElement("a");
    link.href = a.href;
    if (a.newTab !== false) {
      link.target = "_blank";
      link.rel = "noopener";
    }
    link.className = "icon-btn";
    link.title = a.title;
    link.setAttribute("aria-label", a.title);
    link.innerHTML = a.icon;
    inner.appendChild(link);
  }
  td.appendChild(inner);
  return td;
}

function numCell(n) {
  const td = document.createElement("td");
  td.className = "num";
  td.textContent = (n ?? 0).toLocaleString();
  return td;
}

// ---- Section: missing flag entity ----

// Wikidata "create a new item" URL. We can't deep-link statements via
// query params (Special:NewItem only takes label/description), so the
// editor will set instance-of + flag-of by hand after landing.
const WIKIDATA_NEW_ITEM_URL = "https://www.wikidata.org/wiki/Special:NewItem";

function missingEntityRow(rec) {
  const tr = document.createElement("tr");
  const subjCell = document.createElement("td");
  const a = document.createElement("a");
  a.href = wdUrl(rec.subject_qid);
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = rec.subject_qid;
  subjCell.appendChild(a);
  if (rec.source === "auto") {
    subjCell.appendChild(document.createTextNode(" "));
    const tag = document.createElement("span");
    tag.className = "reason-tag";
    tag.textContent = "auto";
    tag.title = "Auto-detected by scripts/refresh-p41-p163.mjs: this subject's " +
      "Wikidata entity has a P41 (image of flag) statement but no P163 (flag) " +
      "linking to a dedicated flag entity.";
    subjCell.appendChild(tag);
  }
  subjCell.appendChild(document.createElement("br"));
  const name = document.createElement("span");
  name.className = "muted";
  name.textContent = rec.subject_name;
  subjCell.appendChild(name);
  tr.appendChild(subjCell);

  // Curated entries have `kind`; auto entries have `count` + p41_files.
  const detailCell = document.createElement("td");
  if (rec.kind) {
    detailCell.textContent = rec.kind;
  } else if (rec.source === "auto") {
    detailCell.textContent = `${(rec.count ?? 0).toLocaleString()} OSM use${rec.count === 1 ? "" : "s"}`;
    if (rec.p41_files?.length) {
      detailCell.title = `P41 image${rec.p41_files.length > 1 ? "s" : ""}:\n  ` +
        rec.p41_files.join("\n  ");
    }
  }
  tr.appendChild(detailCell);

  tr.appendChild(actionsCell([
    { href: wdUrl(rec.subject_qid), title: "Open subject on Wikidata", icon: ICON_WIKIDATA },
    { href: WIKIDATA_NEW_ITEM_URL, title: "Create new flag entity on Wikidata", icon: ICON_PLUS },
  ]));
  return tr;
}

// ---- Section 1: not classified as a flag ----

function notFlagRow(rec) {
  const tr = document.createElement("tr");
  // Non-flag records aren't in flags.json so we don't have a thumbnail or
  // flagName; build a minimal QID cell instead of using flagCell().
  const qidCell = document.createElement("td");
  const a = document.createElement("a");
  a.href = wdUrl(rec.qid);
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = rec.qid;
  qidCell.appendChild(a);
  qidCell.appendChild(document.createElement("br"));
  const name = document.createElement("span");
  name.className = "muted";
  name.textContent = rec.name;
  qidCell.appendChild(name);
  tr.appendChild(qidCell);
  tr.appendChild(numCell(rec.count));
  // Two fix paths: either Wikidata should classify this entity as a flag,
  // or the OSM mappers used the wrong QID and the tags should be retagged
  // to point at the actual flag entity. Both buttons offered.
  tr.appendChild(actionsCell([
    { href: wdUrl(rec.qid), title: "Open on Wikidata", icon: ICON_WIKIDATA },
    { href: overpassTurboUrl(rec.qid), title: "Find OSM tags in overpass-turbo", icon: ICON_MAP_PIN },
  ]));
  return tr;
}

// ---- Section 2: missing image ----

function noImageRow(f) {
  const tr = document.createElement("tr");
  tr.appendChild(flagCell(f));
  tr.appendChild(numCell(f.count));
  tr.appendChild(wdEditCell(f.qid, "Add P18 image on Wikidata"));
  return tr;
}

// ---- Section 2.4: image on P41 instead of P18 ----

// Renders one row of the misplaced-P41 section. Uses the flag's live
// flags.json record (which has the working thumbnail via the P41
// fallback), so the curator sees the actual image they're going to be
// moving from P41 → P18 on Wikidata.
function misplacedP41Row(flag) {
  const tr = document.createElement("tr");
  tr.appendChild(flagCell(flag));
  tr.appendChild(numCell(flag.count));
  tr.appendChild(wdEditCell(flag.qid, "Move image from P41 to P18 on Wikidata"));
  return tr;
}

// ---- Section 2.5: missing reverse image (P7417) ----

function commonsFileUrl(filename) {
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(filename.replace(/ /g, "_"))}`;
}

// Build an inline list of clickable Commons filename candidates. Used for
// both the reverse-side list (modern + historical rows) and the obverse-
// side list (historical rows only).
function candidateList(candidates) {
  const list = document.createElement("ul");
  list.className = "reverse-candidates";
  for (const c of candidates) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = commonsFileUrl(c);
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = c;
    li.appendChild(a);
    list.appendChild(li);
  }
  return list;
}

// Cell that lists Commons candidate filenames. For historical rows it
// shows two labelled sub-lists (obverse + reverse) — an editor creating a
// new Wikidata entity for the historical flag needs both. For modern rows
// it shows a single unlabelled reverse list.
function reverseCandidatesCell(rec) {
  const td = document.createElement("td");
  const reverse = rec.reverseCandidates ?? [];
  const obverse = rec.obverseCandidates ?? [];
  if (reverse.length === 0 && obverse.length === 0) {
    const muted = document.createElement("span");
    muted.className = "muted";
    muted.textContent = "(no Commons match — search manually)";
    td.appendChild(muted);
    return td;
  }
  // Historical rows: label both sides so the editor knows which is which.
  if (rec.historical) {
    if (obverse.length > 0) {
      const h = document.createElement("div");
      h.className = "candidate-heading";
      h.textContent = "Obverse";
      td.appendChild(h);
      td.appendChild(candidateList(obverse));
    }
    if (reverse.length > 0) {
      const h = document.createElement("div");
      h.className = "candidate-heading";
      h.textContent = "Reverse";
      td.appendChild(h);
      td.appendChild(candidateList(reverse));
    }
    return td;
  }
  // Modern rows: just the reverse list, no headings needed.
  td.appendChild(candidateList(reverse));
  return td;
}

function missingReverseRow(rec, flagsByQid) {
  const tr = document.createElement("tr");
  if (rec.historical) tr.classList.add("historical-mismatch");
  // Use the live flag record for the thumbnail / label when we have one.
  const flag = flagsByQid.get(rec.qid) ?? { qid: rec.qid, name: rec.name };
  const fcell = flagCell(flag);
  // If the Wikipedia list points at a historical version but the QID we
  // carry is the modern flag entity, append a visible "historical" badge
  // with the explanation as a tooltip. The fix for these is to create a
  // brand-new Wikidata entity for the historical flag, not to add P7417
  // to the modern one.
  if (rec.historical) {
    const badge = document.createElement("span");
    badge.className = "historical-badge";
    badge.textContent = rec.period
      ? `historical reverse (${rec.period})`
      : "historical reverse";
    badge.title = rec.historical;
    fcell.querySelector("div")?.appendChild(document.createElement("br"));
    fcell.querySelector("div")?.appendChild(badge);
  }
  tr.appendChild(fcell);
  tr.appendChild(reverseCandidatesCell(rec));
  tr.appendChild(numCell(rec.count));
  // Historical rows get a "Create new Wikidata item" action plus a link to
  // the modern entity for cross-reference. Modern rows get the original
  // "Add P7417" edit-on-Wikidata action.
  if (rec.historical) {
    tr.appendChild(actionsCell([
      { href: WIKIDATA_NEW_ITEM_URL, title: "Create a new Wikidata item for the historical flag", icon: ICON_PLUS },
      { href: wdUrl(rec.qid), title: `Open ${rec.qid} (modern flag) for reference`, icon: ICON_WIKIDATA },
    ]));
  } else {
    tr.appendChild(wdEditCell(rec.qid, "Add P7417 reverse image on Wikidata"));
  }
  return tr;
}

// ---- Section 3: colors ----

function colorsWdEmptyRow(f) {
  const tr = document.createElement("tr");
  tr.appendChild(flagCell(f));
  const ours = document.createElement("td");
  ours.appendChild(renderSwatches(f.colors));
  tr.appendChild(ours);
  tr.appendChild(numCell(f.count));
  tr.appendChild(wdEditCell(f.qid, "Add P462 colors on Wikidata"));
  return tr;
}

function colorsMismatchRow(f) {
  const tr = document.createElement("tr");
  tr.appendChild(flagCell(f));
  const wd = document.createElement("td");
  wd.appendChild(renderSwatches(f.wdColors));
  tr.appendChild(wd);
  const ours = document.createElement("td");
  ours.appendChild(renderSwatches(f.colors));
  tr.appendChild(ours);
  tr.appendChild(numCell(f.count));
  // Mismatch could be either side's error — give the user both fix paths.
  tr.appendChild(actionsCell([
    { href: wdUrl(f.qid), title: "Edit on Wikidata", icon: ICON_WIKIDATA },
    { href: `curate.html?qid=${f.qid}`, title: "Curate locally", icon: ICON_PENCIL, newTab: false },
  ]));
  return tr;
}

function colorsUnknownRow(f) {
  const tr = document.createElement("tr");
  tr.appendChild(flagCell(f));
  tr.appendChild(numCell(f.count));
  tr.appendChild(wdEditCell(f.qid, "Add P462 colors on Wikidata"));
  return tr;
}

// ---- main ----

function fmtTotal(label, items) {
  if (items.length === 0) return "(none)";
  const total = items.reduce((n, r) => n + (r.count ?? 0), 0);
  return `${items.length.toLocaleString()} ${label}, covering ${total.toLocaleString()} OSM uses`;
}

async function main() {
  let review, nonFlag, flagsData, missingEntities, missingP7417;
  try {
    // review.json gives us the set of QIDs already actionable as an OSM-side
    // retag — those live on review.html, not here. We subtract them from the
    // "not classified as a flag" section so this page only shows records
    // where the *Wikidata* entity needs the fix.
    const [r1, r2, r3, r4, r5, r6] = await Promise.all([
      fetch("data/review.json"),
      fetch("data/non-flag-qids.json"),
      fetch("data/flags.json"),
      fetch("data/missing-flag-entities.json"),
      // Auto-generated by scripts/refresh-p41-p163.mjs. May not exist yet —
      // soft-fail so the page still works on a fresh checkout.
      fetch("data/missing-flag-entities-auto.json").catch(() => null),
      // Auto-generated by scripts/refresh-missing-p7417.mjs. Same deal.
      fetch("data/missing-p7417.json").catch(() => null),
    ]);
    if (!r1.ok || !r2.ok || !r3.ok || !r4.ok) throw new Error("data fetch failed");
    review   = await r1.json();
    nonFlag  = await r2.json();
    flagsData = await r3.json();
    missingEntities = await r4.json();
    if (r5 && r5.ok) {
      const auto = await r5.json();
      // Union with the curated list. Curated entries win when the same QID
      // appears in both — they have the human-set "kind" field.
      const curatedQids = new Set((missingEntities.entries ?? []).map((e) => e.subject_qid));
      const extras = (auto.entries ?? []).filter((e) => !curatedQids.has(e.subject_qid));
      missingEntities = {
        ...missingEntities,
        entries: [...(missingEntities.entries ?? []), ...extras],
      };
    }
    missingP7417 = (r6 && r6.ok) ? await r6.json() : { candidates: [] };
  } catch (e) {
    console.error(e);
    document.querySelectorAll(".suggestions-blurb").forEach((p) => {
      p.textContent = "Couldn't load data — run `npm run build` first.";
    });
    return;
  }

  const coveredByReview = new Set((review.suggestions ?? []).map((s) => s.bad_qid));

  // Section 1: non-flag QIDs that DON'T have a P163 suggestion. Those are the
  // ones Wikidata itself needs a P31 edit on; P163 cases are an OSM retag.
  const notFlagOnly = nonFlag
    .filter((r) => !coveredByReview.has(r.qid))
    .sort(byCountDesc);

  // Records covered by review.json shouldn't appear in any "fix this entity
  // on Wikidata" section — the right fix is an OSM retag to the dedicated
  // flag entity, not editing the (misused) subject entity. E.g. asking
  // someone to add P18/P462 to Q7809 UNESCO is wrong; the flag image and
  // colors belong on Q140002971 (flag of UNESCO).
  const flagsForWdFix = flagsData.flags.filter((f) => !coveredByReview.has(f.qid));

  // Section 2: flag records without a P18 image.
  const noImage = flagsForWdFix
    .filter((f) => !f.file)
    .sort(byCountDesc);

  // Section 3: color disagreements between Wikidata (wdColors) and us
  // (colors, which is wdColors plus any override). Three buckets:
  //   a) WD empty, we have some — straightforward "add P462 on Wikidata".
  //   b) Both populated but lengths differ — review which side is right.
  //   c) Neither has colors — long-tail unclassified.
  const wdEmpty = [];
  const mismatch = [];
  const unknown = [];
  for (const f of flagsForWdFix) {
    const w = f.wdColors?.length ?? 0;
    const c = f.colors?.length ?? 0;
    if (w === 0 && c > 0) wdEmpty.push(f);
    else if (w > 0 && c > 0 && w !== c) mismatch.push(f);
    else if (w === 0 && c === 0) unknown.push(f);
  }
  wdEmpty.sort(byCountDesc);
  mismatch.sort(byCountDesc);
  unknown.sort(byCountDesc);

  // Hide subjects that already have a P163 → flag entity link. Those don't
  // need a *new* flag entity created (the flag entity exists); they need OSM
  // mappers to retag flag:wikidata to point at it, which is what review.html
  // already surfaces.
  const missingFiltered = (missingEntities.entries ?? []).filter(
    (e) => !coveredByReview.has(e.subject_qid)
  );
  // Sort: highest OSM count first (auto entries carry count; curated entries
  // don't, so they fall to the bottom). Within each group, sort by QID asc.
  const missing = missingFiltered.sort((a, b) => {
    const diff = (b.count ?? -1) - (a.count ?? -1);
    if (diff !== 0) return diff;
    return (a.subject_qid > b.subject_qid ? 1 : -1);
  });
  document.getElementById("missing-entity-count").textContent =
    `— ${missing.length.toLocaleString()} subject${missing.length === 1 ? "" : "s"}`;
  const missingBody = document.getElementById("missing-entity-rows");
  for (const rec of missing) missingBody.appendChild(missingEntityRow(rec));

  document.getElementById("not-flag-count").textContent =
    `— ${fmtTotal("records", notFlagOnly)}`;
  document.getElementById("no-image-count").textContent =
    `— ${fmtTotal("records", noImage)}`;
  document.getElementById("colors-count").textContent =
    `— ${(wdEmpty.length + mismatch.length).toLocaleString()} actionable, ${unknown.length.toLocaleString()} unknown`;

  const notFlagBody = document.getElementById("not-flag-rows");
  for (const rec of notFlagOnly) notFlagBody.appendChild(notFlagRow(rec));

  const noImageBody = document.getElementById("no-image-rows");
  for (const f of noImage) noImageBody.appendChild(noImageRow(f));

  // Misplaced-P41 section. Derive from flags.json: any record whose
  // image came from the P41 fallback (not the canonical P18). No extra
  // fetch needed — wdImageProperty is set on the record during build.
  // Same sort as other sections: highest OSM count first.
  const p41Flags = flagsForWdFix
    .filter((f) => f.wdImageProperty === "P41")
    .sort(byCountDesc);
  document.getElementById("misplaced-p41-count").textContent =
    `— ${fmtTotal("records", p41Flags)}`;
  const p41Body = document.getElementById("misplaced-p41-rows");
  for (const f of p41Flags) p41Body.appendChild(misplacedP41Row(f));

  // Missing-P7417 section. Already sorted by OSM count desc on disk.
  const flagsByQid = new Map(flagsData.flags.map((f) => [f.qid, f]));
  const p7417Candidates = missingP7417.candidates ?? [];
  document.getElementById("missing-reverse-count").textContent =
    `— ${fmtTotal("records", p7417Candidates)}`;
  const p7417Body = document.getElementById("missing-reverse-rows");
  for (const rec of p7417Candidates) {
    p7417Body.appendChild(missingReverseRow(rec, flagsByQid));
  }

  document.getElementById("colors-wd-empty-head").textContent =
    `We have colors, Wikidata doesn't (${wdEmpty.length.toLocaleString()})`;
  const wdEmptyBody = document.getElementById("colors-wd-empty-rows");
  for (const f of wdEmpty) wdEmptyBody.appendChild(colorsWdEmptyRow(f));

  document.getElementById("colors-mismatch-head").textContent =
    `Color count mismatch (${mismatch.length.toLocaleString()})`;
  const mismatchBody = document.getElementById("colors-mismatch-rows");
  for (const f of mismatch) mismatchBody.appendChild(colorsMismatchRow(f));

  document.getElementById("colors-unknown-head").textContent =
    `Neither side has colors (${unknown.length.toLocaleString()})`;
  const unknownBody = document.getElementById("colors-unknown-rows");
  for (const f of unknown) unknownBody.appendChild(colorsUnknownRow(f));
}

main();
