let teams = [];
let selectedTeamIds = null;
const TEAM_COLORS = [
  "#1f6f43", "#2563eb", "#c2410c", "#7e22ce", "#0f766e",
  "#be123c", "#a16207", "#4f46e5", "#047857", "#b91c1c"
];

const teamTiles = document.querySelector("#teamTiles");
const gamesElement = document.querySelector("#games");
const statusElement = document.querySelector("#status");
const dialog = document.querySelector("#teamDialog");

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error((await response.json()).error || "Anfrage fehlgeschlagen");
  return response.json();
}

let staticMode = false;

function formatDate(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  return {
    day: new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" }).format(date),
    weekday: new Intl.DateTimeFormat("de-DE", { weekday: "short" }).format(date)
  };
}

function teamColor(team, index) {
  return /^#[0-9a-f]{6}$/i.test(team.color || "")
    ? team.color
    : TEAM_COLORS[index % TEAM_COLORS.length];
}

function getGroupKey(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  if (weekday !== 0 && weekday !== 6) return `date:${dateString}`;
  if (weekday === 0) date.setUTCDate(date.getUTCDate() - 1);
  return `weekend:${date.toISOString().slice(0, 10)}`;
}

function groupHeading(key) {
  if (key.startsWith("date:")) {
    return new Intl.DateTimeFormat("de-DE", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(new Date(`${key.slice(5)}T12:00:00`));
  }

  const start = new Date(`${key.slice(8)}T12:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const startDay = new Intl.DateTimeFormat("de-DE", { day: "numeric" }).format(start);
  const endDay = new Intl.DateTimeFormat("de-DE", { day: "numeric" }).format(end);
  const startMonth = new Intl.DateTimeFormat("de-DE", { month: "long" }).format(start);
  const endMonth = new Intl.DateTimeFormat("de-DE", { month: "long" }).format(end);
  const year = new Intl.DateTimeFormat("de-DE", { year: "numeric" }).format(end);
  const dates = startMonth === endMonth
    ? `${startDay}.–${endDay}. ${endMonth} ${year}`
    : `${startDay}. ${startMonth} – ${endDay}. ${endMonth} ${year}`;
  return `Wochenende · ${dates}`;
}

function toggleTeam(id) {
  if (selectedTeamIds === null) {
    selectedTeamIds = new Set([id]);
  } else if (selectedTeamIds.has(id)) {
    selectedTeamIds.delete(id);
    if (selectedTeamIds.size === 0) selectedTeamIds = null;
  } else {
    selectedTeamIds.add(id);
    if (selectedTeamIds.size === teams.length) selectedTeamIds = null;
  }
  render();
}

function renderTeamTiles() {
  teamTiles.replaceChildren();

  const allButton = document.createElement("button");
  allButton.type = "button";
  allButton.className = "team-tile team-tile-all";
  allButton.textContent = "Alle Mannschaften";
  allButton.setAttribute("aria-pressed", String(selectedTeamIds === null));
  if (selectedTeamIds === null) allButton.classList.add("selected");
  allButton.addEventListener("click", () => {
    selectedTeamIds = null;
    render();
  });
  teamTiles.append(allButton);

  teams.forEach((team, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "team-tile";
    button.textContent = team.name;
    button.style.setProperty("--team-color", teamColor(team, index));
    const selected = selectedTeamIds === null || selectedTeamIds.has(team.id);
    button.setAttribute("aria-pressed", String(selected));
    if (selected) button.classList.add("selected");
    button.addEventListener("click", () => toggleTeam(team.id));
    teamTiles.append(button);
  });
}

function render() {
  renderTeamTiles();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let games = teams.flatMap((team, index) => team.games.map((game) => ({
    ...game,
    teamName: team.name,
    teamClubName: team.clubName || "SFN Vechta",
    teamColor: teamColor(team, index),
    teamId: team.id
  })));

  if (selectedTeamIds !== null) games = games.filter((game) => selectedTeamIds.has(game.teamId));
  games = games.filter((game) => new Date(`${game.date}T23:59:59`) >= today);

  games.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  const syncTimes = teams.map((team) => team.lastSync).filter(Boolean).sort();
  const syncErrors = teams.map((team) => team.syncError).filter(Boolean);
  if (syncErrors.length) {
    statusElement.textContent = `${games.length} Spiel${games.length === 1 ? "" : "e"} · Aktualisierung fehlgeschlagen: ${syncErrors.join(" · ")}`;
  } else {
    statusElement.textContent = syncTimes.length
      ? `${games.length} Spiel${games.length === 1 ? "" : "e"} · zuletzt aktualisiert ${new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short" }).format(new Date(syncTimes.at(-1)))}`
      : `${games.length} Spiel${games.length === 1 ? "" : "e"} · noch nicht aktualisiert`;
  }

  if (!games.length) {
    gamesElement.innerHTML = `<div class="empty"><strong>Noch keine Spiele in dieser Ansicht</strong>Aktualisiere die Spielpläne oder füge eine Mannschaft hinzu.</div>`;
    return;
  }

  const groups = new Map();
  for (const game of games) {
    const key = getGroupKey(game.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(game);
  }

  gamesElement.innerHTML = [...groups.entries()].map(([key, groupedGames]) => `
    <section class="weekend-group">
      <h2 class="weekend-heading">${groupHeading(key)}</h2>
      <div class="weekend-games">
        ${groupedGames.map((game) => {
          const date = formatDate(game.date);
          return `<article class="game" style="--team-color: ${game.teamColor}">
            <div class="date"><span>${date.weekday}</span><strong>${date.day}</strong></div>
            <div class="match">
              <span class="badge">${game.teamName}</span>
              <div class="match-team">${game.home ? game.teamClubName : game.opponent}<small>${game.home ? `gegen ${game.opponent}` : `bei ${game.teamClubName}`}</small></div>
            </div>
            <div class="location">
              <strong>${game.time ? `${game.time} Uhr` : "Uhrzeit offen"}</strong>
              <span>${game.home ? "Heimspiel" : "Auswärtsspiel"}${game.venue ? ` · ${game.venue}` : ""}</span>
            </div>
          </article>`;
        }).join("")}
      </div>
    </section>
  `).join("");
}

async function load() {
  try {
    teams = await api("/api/teams");
  } catch {
    staticMode = true;
    teams = await fetch("./data/teams.json").then((response) => {
      if (!response.ok) throw new Error("Teamdaten konnten nicht geladen werden");
      return response.json();
    });
    document.querySelector("#syncButton").hidden = true;
    document.querySelector("#addTeam").hidden = true;
  }
  const excludedByDefault = teams.filter((team) => team.defaultExcluded);
  if (excludedByDefault.length) {
    selectedTeamIds = new Set(teams.filter((team) => !team.defaultExcluded).map((team) => team.id));
  }
  render();
}

document.querySelector("#syncButton").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.classList.add("loading");
  statusElement.textContent = "Spielpläne werden aktualisiert …";
  try {
    teams = await api("/api/sync", { method: "POST" });
  } catch (error) {
    statusElement.textContent = error.message;
  }
  button.disabled = false;
  button.classList.remove("loading");
  render();
});

document.querySelector("#addTeam").addEventListener("click", () => {
  document.querySelector("#teamId").value = "";
  document.querySelector("#teamName").value = "";
  document.querySelector("#teamUrl").value = "";
  document.querySelector("#deleteTeam").hidden = true;
  dialog.showModal();
});

document.querySelector("#teamForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = document.querySelector("#teamId").value;
  if (id) {
    const team = teams.find((item) => item.id === id);
    team.name = document.querySelector("#teamName").value;
    team.url = document.querySelector("#teamUrl").value;
  } else {
    const usedColors = new Set(teams.map((team, index) => teamColor(team, index)));
    teams.push({
      id: `team-${Date.now()}`,
      name: document.querySelector("#teamName").value,
      url: document.querySelector("#teamUrl").value,
      color: TEAM_COLORS.find((color) => !usedColors.has(color)) || TEAM_COLORS[teams.length % TEAM_COLORS.length],
      games: [],
      lastSync: null,
      syncError: null
    });
  }
  teams = await api("/api/teams", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(teams)
  });
  selectedTeamIds = null;
  dialog.close();
  render();
});

load().catch((error) => {
  statusElement.textContent = error.message;
});
