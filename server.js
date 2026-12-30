import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = join(root, "data");
const dataFile = join(dataDir, "teams.json");

await mkdir(dataDir, { recursive: true });

async function readTeams() {
  try {
    return JSON.parse(await readFile(dataFile, "utf8"));
  } catch {
    const initial = [
      {
        id: "sfn-weiblich",
        name: "SFN Vechta - männliche E-Jugend",
        url: "https://hvnb-handball.liga.nu/cgi-bin/WebObjects/nuLigaHBDE.woa/wa/teamPortrait?teamtable=2275026&pageState=rueckrunde&championship=HRWN+26%2F27&group=529223",
        games: [],
        lastSync: null,
        syncError: null
      }
    ];
    await writeFile(dataFile, JSON.stringify(initial, null, 2));
    return initial;
  }
}

async function saveTeams(teams) {
  await writeFile(dataFile, JSON.stringify(teams, null, 2));
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString("utf8");
  return body ? JSON.parse(body) : {};
}

function decodeHtml(value) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&ouml;/gi, "ö")
    .replace(/&auml;/gi, "ä")
    .replace(/&uuml;/gi, "ü")
    .replace(/&szlig;/gi, "ß")
    .replace(/\s+/g, " ")
    .trim();
}

function parseNuLiga(html) {
  const games = [];
  const rows = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];

  for (const row of rows) {
    const cells = [...row.matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)]
      .map((match) => decodeHtml(match[1]))
      .filter(Boolean);
    if (!cells.length) continue;

    const text = cells.join(" | ");
    const dateMatch = text.match(/(\d{1,2}\.\d{1,2}\.\d{2,4}|\d{1,2}\.\d{1,2}\.)/);
    const timeMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (!dateMatch) continue;

    const dateText = dateMatch[1];
    let year = dateText.match(/\d{4}$/)?.[0];
    if (!year) {
      const seasonMatch = html.match(/26\/27|25\/26|20\d{2}\/20\d{2}/);
      year = seasonMatch ? (seasonMatch[0].includes("/") ? seasonMatch[0].slice(0, 4) : "2026") : "2026";
    }
    const parts = dateText.replace(/\.$/, "").split(".");
    const isoDate = `${year}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;

    const names = cells.filter((cell) =>
      /[A-Za-zÄÖÜäöüß]/.test(cell) &&
      !/^\d/.test(cell) &&
      !/\b(Halle|Sporthalle|Vechta)\b/i.test(cell)
    );

    if (names.length < 2) continue;

    const venueCell = cells.find((cell) => /\b(Halle|Sporthalle|Turnhalle|Schul[A-Za-z]|\bVechta\b)/i.test(cell));
    const opponentIndex = names.findIndex((name) =>
      !/^SFN\b/i.test(name) &&
      !/^\d/.test(name)
    );
    const opponent = opponentIndex >= 0 ? names[opponentIndex] : names[names.length - 1];
    const isHome = names.some((name) => /SFN/i.test(name)) &&
      names[0]?.includes("SFN");

    games.push({
      id: `${isoDate}-${timeMatch?.[0] || "00:00"}-${opponent}`.replace(/\s+/g, "-").toLowerCase(),
      date: isoDate,
      time: timeMatch?.[0] || "",
      opponent,
      venue: venueCell || "",
      home: isHome
    });
  }

  const unique = new Map();
  for (const game of games) {
    unique.set(game.id, game);
  }
  return [...unique.values()].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}

async function syncTeam(team) {
  try {
    const response = await fetch(team.url, {
      headers: { "User-Agent": "SFN-Spielplan/1.0" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const html = await response.text();
    team.games = parseNuLiga(html);
    team.lastSync = new Date().toISOString();
    team.syncError = null;
    return team;
  } catch (error) {
    const message = error?.message?.includes("fetch failed")
      ? "Die Website ist nicht erreichbar (DNS oder Internetverbindung prüfen)"
      : error.message;
    throw new Error(message);
  }
}

function json(response, status = 200) {
  return new Response(JSON.stringify(response), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}

async function handler(req) {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "GET" && url.pathname === "/api/teams") {
    return json(await readTeams());
  }

  if (req.method === "PUT" && url.pathname === "/api/teams") {
    const teams = await readJson(req);
    if (!Array.isArray(teams)) return json({ error: "Ungültige Daten" }, 400);
    await saveTeams(teams);
    return json(teams);
  }

  if (req.method === "POST" && url.pathname === "/api/sync") {
    const teams = await readTeams();
    for (const team of teams) {
      if (!team.url) continue;
      try {
        await syncTeam(team);
      } catch (error) {
        team.syncError = error.message;
      }
    }
    await saveTeams(teams);
    return json(teams);
  }

  const publicFile = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const filePath = normalize(join(root, "public", publicFile));
  if (!filePath.startsWith(join(root, "public"))) return json({ error: "Nicht gefunden" }, 404);

  try {
    const content = await readFile(filePath);
    const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };
    return new Response(content, {
      headers: { "Content-Type": `${types[extname(filePath)] || "application/octet-stream"}; charset=utf-8` }
    });
  } catch {
    return json({ error: "Nicht gefunden" }, 404);
  }
}

createServer(async (req, res) => {
  try {
    const response = await handler(req);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: error.message }));
  }
}).listen(process.env.PORT || 3000, "0.0.0.0", () => {
  console.log(`Spielplan läuft auf http://localhost:${process.env.PORT || 3000}`);
});
