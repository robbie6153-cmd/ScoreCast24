import { db } from "./firebase.js?v=107";
import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-firestore.js";
import { resultsByRound } from "./results.js?v=6";

console.log("leaderboard.js loaded English League v19");

const leaderboardContainer = document.getElementById("leaderboardContainer");
const weekLeaderboardTab =
  document.getElementById("weekLeaderboardTab") ||
  document.getElementById("groupStageTotalTab");
const seasonLeaderboardTab = document.getElementById("seasonLeaderboardTab");
const weekSelectorContainer = document.getElementById("weekSelectorContainer");
const weekSelector = document.getElementById("weekSelector");

const englishLeagueRounds = [
  {
    id: "English League Week 0",
    label: "Week 0 - Championship",
    storedRound: "English League Week One",
    resultsRound: "English League Week 0"
  },
  {
    id: "English League Week 1",
    label: "Week 1",
    storedRound: "English League Week Two",
    resultsRound: "English League Week 1"
  },
  {
    id: "English League Week 2",
    label: "Week 2",
    storedRound: "English League Week Three",
    resultsRound: "English League Week 2"
  },
  {
    id: "English League Week 3",
    label: "Week 3",
    storedRound: "English League Week Four",
    resultsRound: "English League Week 3"
  },
  ...[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map(week => ({
    id: `English League Week ${week}`,
    label: `Week ${week}`,
    storedRound: `English League Week ${week}`,
    resultsRound: `English League Week ${week}`
  }))
];

// Week 16 is open for predictions. Week 15 is the default standings view.
const currentRound = "English League Week 16";
const currentLeaderboardRound = "English League Week 15";

let selectedRound = currentLeaderboardRound;
let activeLeaderboard = "week";
let predictionDocuments = [];
let liveResultsByRound = {};
let loading = false;
let hasLoaded = false;

const myUsername = normaliseUsername(
  localStorage.getItem("scorecast24Username")
);

function normaliseUsername(username) {
  return String(username || "").trim().toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function timestampToMillis(timestamp) {
  if (!timestamp) return null;
  if (typeof timestamp.toMillis === "function") return timestamp.toMillis();
  if (timestamp instanceof Date) return timestamp.getTime();
  if (typeof timestamp.seconds === "number") return timestamp.seconds * 1000;
  return null;
}

function getRoundNumber(roundId) {
  const match = String(roundId || "").match(/Week\s+(\d+)/i);
  return match ? Number(match[1]) : -1;
}

function getRoundConfig(roundId) {
  return englishLeagueRounds.find(round => round.id === roundId);
}

function getLogicalRoundFromStoredRound(storedRound) {
  return englishLeagueRounds.find(
    round => round.storedRound === storedRound || round.id === storedRound
  )?.id;
}

function buildWeekSelector() {
  if (!weekSelector) return;

  weekSelector.replaceChildren();

  for (const round of [...englishLeagueRounds].reverse()) {
    const option = document.createElement("option");
    option.value = round.id;
    option.textContent = round.label;
    weekSelector.appendChild(option);
  }

  weekSelector.value = selectedRound;
}

async function loadPredictionDocuments() {
  const snapshot = await getDocs(collection(db, "scorecast24_predictions"));
  const entries = [];

  snapshot.forEach(docSnap => {
    const data = docSnap.data();
    const logicalRound = getLogicalRoundFromStoredRound(data.round);
    if (!logicalRound) return;

    entries.push({
      id: docSnap.id,
      username: data.username || "Unknown",
      round: data.round,
      logicalRound,
      predictions: Array.isArray(data.predictions) ? data.predictions : [],
      submittedAtMillis: timestampToMillis(data.submittedAt)
    });
  });

  return entries;
}

async function loadLiveResults() {
  const snapshot = await getDocs(collection(db, "scorecast24_results"));
  const finishedStatuses = new Set(["FT", "AET", "PEN"]);
  const results = Object.create(null);

  snapshot.forEach(docSnap => {
    const data = docSnap.data();
    const round = String(data.round ?? "").trim();
    const fixtureId = String(data.fixtureId ?? "").trim();
    if (!round || !fixtureId) return;

    const status = String(data.status ?? "").trim().toUpperCase();
    const isFinished = finishedStatuses.has(status);

    results[round] ??= Object.create(null);
    results[round][fixtureId] = {
      homeScore: isFinished ? data.homeScore ?? null : null,
      awayScore: isFinished ? data.awayScore ?? null : null,
      status
    };
  });

  return results;
}

function getResultsForLogicalRound(logicalRound) {
  const config = getRoundConfig(logicalRound);
  if (!config) return {};

  const merged = {
    ...liveResultsByRound[config.resultsRound],
    ...liveResultsByRound[logicalRound]
  };

  const manual = {
    ...resultsByRound[config.resultsRound],
    ...resultsByRound[logicalRound]
  };

  for (const [fixtureId, result] of Object.entries(manual)) {
    if (
      (result?.homeScore != null && result?.awayScore != null) ||
      !Object.hasOwn(merged, fixtureId)
    ) {
      merged[fixtureId] = result;
    }
  }

  return merged;
}

function calculateRoundStats(predictions, roundResults) {
  let points = null;
  let exactScores = 0;

  for (const prediction of predictions) {
    if (
      !prediction ||
      prediction.void === true ||
      prediction.predictedHome == null ||
      prediction.predictedAway == null
    ) continue;

    const result = roundResults[String(prediction.fixtureId ?? "")];
    if (result?.homeScore == null || result?.awayScore == null) continue;

    const predictedHome = Number(prediction.predictedHome);
    const predictedAway = Number(prediction.predictedAway);
    const actualHome = Number(result.homeScore);
    const actualAway = Number(result.awayScore);

    if (![predictedHome, predictedAway, actualHome, actualAway].every(Number.isFinite)) {
      continue;
    }

    points ??= 0;

    if (predictedHome === actualHome && predictedAway === actualAway) {
      points += 5;
      exactScores += 1;
    } else if (predictedHome === predictedAway && actualHome === actualAway) {
      points += 3;
    } else if (predictedHome < predictedAway && actualHome < actualAway) {
      points += 2;
    } else if (predictedHome > predictedAway && actualHome > actualAway) {
      points += 1;
    }
  }

  return { points, exactScores };
}

function sortLeaderboard(rows) {
  return rows.sort((a, b) =>
    (b.points ?? -1) - (a.points ?? -1) ||
    b.exactScores - a.exactScores ||
    (a.submittedAtMillis ?? Infinity) - (b.submittedAtMillis ?? Infinity) ||
    String(a.username).localeCompare(String(b.username))
  );
}

function buildWeekLeaderboard(logicalRound) {
  const roundResults = getResultsForLogicalRound(logicalRound);

  const rows = predictionDocuments
    .filter(entry => entry.logicalRound === logicalRound)
    .map(entry => ({
      username: entry.username,
      submittedAtMillis: entry.submittedAtMillis,
      viewId: entry.id,
      viewRound: entry.round,
      viewLogicalRound: entry.logicalRound,
      ...calculateRoundStats(entry.predictions, roundResults)
    }));

  return sortLeaderboard(rows);
}

function buildSeasonLeaderboard() {
  const players = new Map();
  const resultsByLogicalRound = new Map();
  const latestWeek = getRoundNumber(currentRound);

  for (const entry of predictionDocuments) {
    if (getRoundNumber(entry.logicalRound) > latestWeek) continue;

    const usernameKey = normaliseUsername(entry.username);
    if (!usernameKey) continue;

    if (!players.has(usernameKey)) {
      players.set(usernameKey, {
        username: entry.username,
        points: null,
        exactScores: 0,
        submittedAtMillis: null,
        viewId: null,
        viewRound: null,
        viewLogicalRound: null
      });
    }

    if (!resultsByLogicalRound.has(entry.logicalRound)) {
      resultsByLogicalRound.set(
        entry.logicalRound,
        getResultsForLogicalRound(entry.logicalRound)
      );
    }

    const player = players.get(usernameKey);
    const stats = calculateRoundStats(
      entry.predictions,
      resultsByLogicalRound.get(entry.logicalRound)
    );

    if (stats.points !== null) {
      player.points = (player.points ?? 0) + stats.points;
      player.exactScores += stats.exactScores;
    }

    if (
      entry.submittedAtMillis != null &&
      (player.submittedAtMillis == null || entry.submittedAtMillis < player.submittedAtMillis)
    ) {
      player.submittedAtMillis = entry.submittedAtMillis;
    }

    if (
      !player.viewLogicalRound ||
      getRoundNumber(entry.logicalRound) > getRoundNumber(player.viewLogicalRound)
    ) {
      player.viewId = entry.id;
      player.viewRound = entry.round;
      player.viewLogicalRound = entry.logicalRound;
    }
  }

  return sortLeaderboard([...players.values()]);
}

function displayLeaderboard(rows, heading) {
  if (!leaderboardContainer) return;

  if (!rows.length) {
    leaderboardContainer.innerHTML = `
      <h2>${escapeHtml(heading)}</h2>
      <p>No predictions submitted yet.</p>
    `;
    return;
  }

  leaderboardContainer.innerHTML = `<h2>${escapeHtml(heading)} 🏆</h2>`;

  rows.forEach((row, index) => {
    const div = document.createElement("div");
    const isMe = normaliseUsername(row.username) === myUsername;
    div.className = isMe ? "leaderboard-row my-row" : "leaderboard-row";

    div.innerHTML = `
      <div>#${index + 1}</div>
      <div>
        <div>${escapeHtml(row.username)}</div>
        ${row.viewId
          ? '<div class="view-predictions-text">View predictions</div>'
          : ""}
      </div>
      <div class="leaderboard-points">
        ${row.points == null ? "Score pending match results" : `${row.points} pts`}
      </div>
    `;

    if (row.viewId) {
      div.addEventListener("click", () => {
        localStorage.setItem("viewPredictionId", row.viewId);
        localStorage.setItem("viewPredictionUsername", row.username);
        localStorage.setItem("viewPredictionRound", row.viewRound);
        localStorage.setItem("viewPredictionLogicalRound", row.viewLogicalRound);
        window.location.href = "view-predictions.html";
      });
    }

    leaderboardContainer.appendChild(div);
  });
}

function refreshDisplayedLeaderboard() {
  const showingSeason = activeLeaderboard === "season";

  weekLeaderboardTab?.classList.toggle("active", !showingSeason);
  seasonLeaderboardTab?.classList.toggle("active", showingSeason);

  if (weekSelectorContainer) {
    weekSelectorContainer.style.display = showingSeason ? "none" : "";
  }

  if (!hasLoaded) return;

  if (showingSeason) {
    displayLeaderboard(buildSeasonLeaderboard(), "Season Leaderboard");
    return;
  }

  const label = getRoundConfig(selectedRound)?.label || selectedRound;
  displayLeaderboard(buildWeekLeaderboard(selectedRound), `${label} Leaderboard`);
}

weekLeaderboardTab?.addEventListener("click", () => {
  activeLeaderboard = "week";
  refreshDisplayedLeaderboard();
});

weekSelector?.addEventListener("change", () => {
  if (!getRoundConfig(weekSelector.value)) return;

  selectedRound = weekSelector.value;
  activeLeaderboard = "week";
  refreshDisplayedLeaderboard();
});

seasonLeaderboardTab?.addEventListener("click", () => {
  activeLeaderboard = "season";
  refreshDisplayedLeaderboard();
});

async function refreshLeaderboardData() {
  if (loading) return;

  loading = true;
  let timeout;

  try {
    const [entries, results] = await Promise.race([
      Promise.all([loadPredictionDocuments(), loadLiveResults()]),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Leaderboard load timed out")),
          12000
        );
      })
    ]);

    predictionDocuments = entries;
    liveResultsByRound = results;
    hasLoaded = true;
    refreshDisplayedLeaderboard();
  } catch (error) {
    console.error("Leaderboard load failed:", error);

    if (!hasLoaded) {
      leaderboardContainer.innerHTML = `
        <h2>Leaderboard Error</h2>
        <p>${escapeHtml(error.message)}</p>
      `;
    }
  } finally {
    clearTimeout(timeout);
    loading = false;
  }
}

if (leaderboardContainer) {
  leaderboardContainer.textContent = "Loading English League leaderboard...";
  buildWeekSelector();
  refreshDisplayedLeaderboard();
  refreshLeaderboardData();
  setInterval(refreshLeaderboardData, 60000);
}