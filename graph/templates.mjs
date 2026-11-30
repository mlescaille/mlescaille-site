// Vetted, read-only SPARQL templates. The router model only picks a template id
// and fills slots from a closed list of IRIs; it never writes raw SPARQL here.
export const PREFIXES = `PREFIX : <https://www.mlescaille.com/kg/>
PREFIX ml: <https://www.mlescaille.com/ns#>
PREFIX schema: <https://schema.org/>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>`;

const label = (v, out) => `OPTIONAL { ${v} schema:name|schema:roleName ${out} }`;
// Page resolution: a node's page is one documentedIn hop, or two if it goes through a Story.
const pages = (v, out) => `OPTIONAL { ${v} ml:documentedIn/ml:documentedIn? ${out} . ${out} a ml:Page }`;

// The public page never passes review, so anything marked unapproved stays out of the walk.
const hide = (review, ...vs) => (review ? "" : vs.map((v) => `FILTER NOT EXISTS { ${v} ml:review ml:Unapproved }`).join("\n  "));
const iris = (xs) => xs.map((x) => `:${x}`).join(" ");

export const T = {
  // T1: seed = edges that show one of these skills; expand one hop to both endpoints and their pages.
  skill_evidence: ({ skills, review }) => `SELECT ?edge ?from ?kind ?to ?conf ?impact (GROUP_CONCAT(DISTINCT STR(?page); separator=" ") AS ?pages)
WHERE {
  VALUES ?skill { ${iris(skills)} }
  ?edge rdf:reifies <<( ?s ?k ?o )>> ; ml:showsSkill ?skill ; ml:impact ?impact ; ml:confidence ?conf .
  ?k a ml:EdgeKind . FILTER(?k != ml:documentedIn || ?s = ?skill)
  ${hide(review, "?edge", "?s", "?o")}
  ${label("?s", "?from")} ${label("?o", "?to")}
  # one hop out to the page: prefer the object's page, fall back to the subject's
  ${pages("?o", "?pageO")}
  ${pages("?s", "?pageS")}
  BIND(COALESCE(IF(?k = ml:documentedIn, ?o, ?pageO), ?pageS) AS ?page)
  BIND(STRAFTER(STR(?k), "#") AS ?kind)
  # walk order: what she drove, then what led to it, then pages, then tools
  BIND(IF(?k IN (ml:led, ml:envisioned, ml:owned, ml:contributedTo), 0, IF(?k IN (ml:ledTo, ml:unblocked), 1, IF(?k = ml:documentedIn, 2, 3))) AS ?rank)
}
GROUP BY ?edge ?from ?kind ?to ?conf ?impact ?rank
ORDER BY ?rank DESC(?conf) ?from LIMIT 30`,

  // T2: everything one hop from a node, strongest edges first.
  neighbors: ({ node, review }) => `SELECT ?dir ?kind ?other ?conf ?impact ?edge
WHERE {
  { :${node} ?k ?n ~ ?edge {| ml:confidence ?conf |} BIND("out" AS ?dir) }
  UNION
  { ?n ?k :${node} ~ ?edge {| ml:confidence ?conf |} BIND("in" AS ?dir) }
  ${hide(review, "?edge", "?n")}
  OPTIONAL { ?edge ml:impact ?impact }
  OPTIONAL { ?n schema:name|schema:roleName ?nm }
  BIND(COALESCE(?nm, STR(?n)) AS ?other)
  BIND(STRAFTER(STR(?k), "#") AS ?kind)
}
ORDER BY DESC(?conf) ?kind LIMIT 20`,

  // T3: roles timeline.
  roles: ({ review } = {}) => `SELECT ?role ?org ?start ?end ?conf
WHERE {
  :mari ml:heldRole ?r ~ ?e {| ml:confidence ?conf |} .
  ?r schema:roleName ?role .
  ${hide(review, "?e", "?r")}
  OPTIONAL { ?r ml:atOrganization ?o ~ ?eo . ?o schema:name ?org . ${hide(review, "?eo", "?o")} }
  OPTIONAL { ?e ml:validFrom ?vf } OPTIONAL { ?e ml:validUntil ?vu }
  OPTIONAL { ?r schema:startDate ?ns } OPTIONAL { ?r schema:endDate ?ne }
  BIND(COALESCE(?vf, ?ns) AS ?start)
  BIND(COALESCE(?vu, ?ne) AS ?end)
}
ORDER BY DESC(COALESCE(?end, ?start, "9999"))`,

  // T4: tools by how many projects use them.
  tools: ({ review } = {}) => `SELECT ?tool (COUNT(DISTINCT ?p) AS ?projects) (GROUP_CONCAT(DISTINCT ?pname; separator=", ") AS ?usedIn)
WHERE { ?p ml:builtWith ?t ~ ?e . ?t schema:name ?tool . ?p schema:name ?pname . ${hide(review, "?e", "?p", "?t")} }
GROUP BY ?tool ORDER BY DESC(?projects) ?tool LIMIT 12`,

  // T5: what led to / unblocked a node.
  causes: ({ node, review }) => `SELECT ?cause ?type ?kind ?conf ?impact ?e ?to
WHERE {
  VALUES ?k { ml:ledTo ml:unblocked }
  ?c ?k :${node} ~ ?e {| ml:confidence ?conf ; ml:impact ?impact |} .
  ?c a ?t ; schema:name ?cause .
  :${node} schema:name ?to .
  ${hide(review, "?e", "?c")}
  BIND(STRAFTER(STR(?t), "#") AS ?type) BIND(STRAFTER(STR(?k), "#") AS ?kind)
}
ORDER BY DESC(?conf)`,

  // T6: led / owned edges = "what she drove".
  drove: ({ review } = {}) => `SELECT ?who ?kind ?what ?conf ?impact ?dayJob
WHERE {
  VALUES ?k { ml:led ml:envisioned ml:owned }
  ?s ?k ?o ~ ?e {| ml:confidence ?conf ; ml:impact ?impact |} .
  ?o a ml:Project .
  ${hide(review, "?e", "?o")}
  ?s schema:name|schema:roleName ?who . ?o schema:name ?what .
  OPTIONAL { ?o ml:dayJob ?dj } BIND(COALESCE(?dj, false) AS ?dayJob)
  BIND(STRAFTER(STR(?k), "#") AS ?kind)
}
ORDER BY DESC(?conf) ?what`,

  // T8: what was she doing in <year>? Filters role, affiliation, and
  // project-involvement edges on ml:validFrom / ml:validUntil.
  // validUntil absent + validFrom present = current.
  // Both absent = dates unknown (a gap, not "all time").
  // validFrom absent + validUntil present = ended then, start unknown:
  //   year after the end is "out"; year on or before it is a gap.
  in_year: ({ year, review } = {}) => `SELECT ?from ?kind ?to ?validFrom ?validUntil ?status
WHERE {
  VALUES ?k { ml:heldRole ml:atOrganization ml:led ml:envisioned ml:owned ml:contributedTo }
  ?s ?k ?o ~ ?e {| ml:confidence ?conf |} .
  ${hide(review, "?e", "?s", "?o")}
  ${label("?s", "?from")} ${label("?o", "?to")}
  OPTIONAL { ?e ml:validFrom ?validFrom }
  OPTIONAL { ?e ml:validUntil ?validUntil }
  BIND(${year} AS ?y)
  BIND(IF(BOUND(?validFrom), xsd:integer(SUBSTR(STR(?validFrom), 1, 4)), 0) AS ?fromY)
  BIND(IF(BOUND(?validUntil), xsd:integer(SUBSTR(STR(?validUntil), 1, 4)), 0) AS ?untilY)
  BIND(
    IF(!BOUND(?validFrom) && !BOUND(?validUntil), "dates unknown",
    IF(!BOUND(?validFrom) && BOUND(?validUntil), IF(?y > ?untilY, "out", "dates unknown"),
    IF(BOUND(?validFrom) && !BOUND(?validUntil), IF(?y >= ?fromY, "in", "out"),
    IF(?y >= ?fromY && ?y <= ?untilY, "in", "out"))))
    AS ?status)
  BIND(STRAFTER(STR(?k), "#") AS ?kind)
  FILTER(?status != "out")
}
ORDER BY ?status DESC(?validFrom) ?kind ?from`,

  // T7: gaps. If the seed skill has an open Todo, the answer says "I don't know yet".
  gaps: ({ skills }) => `SELECT ?for ?question
WHERE { VALUES ?n { ${iris(skills)} } ?t a ml:Todo ; ml:todoFor ?n ; ml:question ?question . ?n schema:name ?for }`,
};

// Read-only guard used before any query runs (same rule the function will apply).
export function assertReadOnly(q) {
  const body = q.replace(/"[^"]*"/g, '""');
  if (/\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|ADD|MOVE|COPY|SERVICE)\b/i.test(body)) throw new Error("rejected: not read-only");
  if (!/^\s*(PREFIX[^\n]*\n\s*)*(SELECT|ASK|CONSTRUCT|DESCRIBE)\b/i.test(q)) throw new Error("rejected: not a query form");
  return q;
}
