import { auth, db } from "./firebase.js?v=108";
import { DREAM_CONFIG } from "./dream-config.js?v=10";

import {
  collection,
  getDocsFromServer
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-firestore.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js";

/* =====================================================
   PAGE ELEMENTS
===================================================== */

const dreamLeaderboardContainer =
  document.getElementById("dreamLeaderboardContainer");

const seasonDreamLeaderboardTab =
  document.getElementById("seasonDreamLeaderboardTab");

const dreamWeekSelector =
  document.getElementById("dreamWeekSelector");

const viewMyDreamTeamBtn =
  document.getElementById("viewMyDreamTeamBtn");

/* =====================================================
   CURRENT GAMEWEEK
===================================================== */

const CURRENT_ROUND_ID = String(
  DREAM_CONFIG.currentRoundId
);

const CURRENT_WEEK_NUMBER =
  Number(CURRENT_ROUND_ID.match(/week-(\d+)$/i)?.[1] || 0);

const SEASON_YEAR =
  CURRENT_ROUND_ID.match(/^(\d{4})-/)?.[1] || "2026";

let leaderboardRequestNumber = 0;
let activeMode = "weekly";

/* =====================================================
   HELPERS
===================================================== */

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function getWeekNumber(roundId) {
  const match = String(roundId || "")
    .trim()
    .match(/week-(\d+)$/i);

  return match ? Number(match[1]) : 0;
}

function normaliseRoundId(roundId) {
  const match = String(roundId || "")
    .trim()
    .match(/^(\d{4})-week-(\d+)$/i);

  if (!match) return "";

  return `${match[1]}-week-${String(
    Number(match[2])
  ).padStart(2, "0")}`;
}

function isSameRound(first, second) {
  const a = normaliseRoundId(first);
  const b = normaliseRoundId(second);

  return Boolean(a && b && a === b);
}

function getSubmittedUsername() {
  return sessionStorage.getItem(
    "dreamTeamSubmittedUsername"
  ) || "";
}

function showLeaderboardMessage(message) {
  if (!dreamLeaderboardContainer) return;

  dreamLeaderboardContainer.innerHTML = `
    <p class="leaderboard-empty-message">
      ${escapeHtml(message)}
    </p>
  `;
}

/* =====================================================
   ENTRY POINTS
===================================================== */

function getEntryPoints(entry) {
  if (
    entry.totalPoints !== undefined &&
    entry.totalPoints !== null &&
    Number.isFinite(Number(entry.totalPoints))
  ) {
    return Number(entry.totalPoints);
  }

  if (Array.isArray(entry.players)) {
    return entry.players.reduce(
      (total, player) =>
        total + (Number(player.points) || 0),
      0
    );
  }

  return 0;
}

/* =====================================================
   SORTING AND DUPLICATE ENTRIES
===================================================== */

function sortEntries(entries) {
  return [...entries].sort((a, b) => {
    const pointsDifference =
      Number(b.totalPoints || 0) -
      Number(a.totalPoints || 0);

    if (pointsDifference) return pointsDifference;

    const ratingDifference =
      Number(a.ratingTotal || 0) -
      Number(b.ratingTotal || 0);

    if (ratingDifference) return ratingDifference;

    return String(a.username || "").localeCompare(
      String(b.username || "")
    );
  });
}

function getEntryUserKey(entry) {
  if (entry.uid) return `uid:${entry.uid}`;

  if (entry.email) {
    return `email:${String(entry.email)
      .trim()
      .toLowerCase()}`;
  }

  if (entry.username) {
    return `username:${String(entry.username)
      .trim()
      .toLowerCase()}`;
  }

  return `document:${entry.id}`;
}

function getEntryTimestamp(entry) {
  return Math.max(
    Number(entry.updatedAt?.seconds || 0),
    Number(entry.scoredAt?.seconds || 0),
    Number(entry.submittedAt?.seconds || 0)
  );
}

function entryHasScores(entry) {
  return (
    String(entry.status || "").toLowerCase() === "scored" ||
    Boolean(entry.scoredAt) ||
    getEntryPoints(entry) !== 0
  );
}

function preferEntry(existing, candidate) {
  const existingScored = entryHasScores(existing);
  const candidateScored = entryHasScores(candidate);

  // Prioritise an entry that has actually been scored.

  if (existingScored !== candidateScored) {
    return candidateScored ? candidate : existing;
  }

  const existingIsStandard = Boolean(
    existing.uid &&
    existing.id === `${existing.roundId}_${existing.uid}`
  );

  const candidateIsStandard = Boolean(
    candidate.uid &&
    candidate.id === `${candidate.roundId}_${candidate.uid}`
  );

  if (existingIsStandard !== candidateIsStandard) {
    return candidateIsStandard ? candidate : existing;
  }

  return getEntryTimestamp(candidate) >
    getEntryTimestamp(existing)
    ? candidate
    : existing;
}

function removeRoundDuplicates(entries) {
  const uniqueEntries = new Map();

  for (const entry of entries) {
    const key =
      `${getEntryUserKey(entry)}|` +
      normaliseRoundId(entry.roundId);

    const existing = uniqueEntries.get(key);

    uniqueEntries.set(
      key,
      existing
        ? preferEntry(existing, entry)
        : entry
    );
  }

  return [...uniqueEntries.values()];
}

/* =====================================================
   VALID LEADERBOARD ENTRIES
===================================================== */

function isCountedEntry(entry) {
  const status = String(entry.status || "")
    .trim()
    .toLowerCase();

  const roundId = normaliseRoundId(entry.roundId);
  const week = getWeekNumber(roundId);

  if (!roundId.startsWith(`${SEASON_YEAR}-week-`)) {
    return false;
  }

  if (week < 1 || week > CURRENT_WEEK_NUMBER) {
    return false;
  }

  if (
    status === "draft" ||
    status === "cancelled" ||
    status === "deleted"
  ) {
    return false;
  }

  return (
    status === "submitted" ||
    status === "locked" ||
    status === "scored" ||
    status === "completed" ||
    status === "finalised" ||
    (
      Array.isArray(entry.players) &&
      entry.players.length === DREAM_CONFIG.maxPlayers
    )
  );
}

/* =====================================================
   FETCH FRESH FIRESTORE DATA
===================================================== */

async function getAllEntries() {
  const snapshot = await getDocsFromServer(
    collection(db, "dream_team_entries")
  );

  return snapshot.docs.map(snapshotDoc => {
    const data = snapshotDoc.data();

    return {
      ...data,
      id: snapshotDoc.id,
      totalPoints: getEntryPoints(data)
    };
  });
}

/* =====================================================
   WEEK SELECTOR
===================================================== */

function setupWeekSelector() {
  if (!dreamWeekSelector || CURRENT_WEEK_NUMBER < 1) {
    return;
  }

  dreamWeekSelector.innerHTML = "";

  for (
    let week = CURRENT_WEEK_NUMBER;
    week >= 1;
    week--
  ) {
    const option = document.createElement("option");

    option.value =
      `${SEASON_YEAR}-week-${String(week).padStart(2, "0")}`;

    option.textContent = `Week ${week}`;

    dreamWeekSelector.appendChild(option);
  }

  // Always display the configured current week on startup.

  dreamWeekSelector.value =
    normaliseRoundId(CURRENT_ROUND_ID);
}

/* =====================================================
   RENDER LEADERBOARD
===================================================== */

function renderLeaderboard(entries, mode) {
  if (!dreamLeaderboardContainer) return;

  if (!entries.length) {
    showLeaderboardMessage(
      mode === "weekly"
        ? "No submitted Dream Team entries were found for this week."
        : "No Dream Team season entries are available yet."
    );

    return;
  }

  const submittedUsername =
    getSubmittedUsername().trim().toLowerCase();

  const currentUid = auth.currentUser?.uid || "";

  dreamLeaderboardContainer.innerHTML = `
    <div class="dream-leaderboard-list">

      <div class="dream-leaderboard-header">
        <span>Pos</span>
        <span>Player</span>
        <span>Rating</span>
        <span>Points</span>
      </div>

      ${entries.map((entry, index) => {
        const username =
          entry.username || "ScoreCast24 Player";

        const isCurrentUser = Boolean(
          (currentUid && entry.uid === currentUid) ||
          (
            submittedUsername &&
            username.trim().toLowerCase() === submittedUsername
          )
        );

        return `
          <button
            type="button"
            class="dream-leaderboard-row ${
              isCurrentUser ? "current-dream-player" : ""
            }"
            data-entry-id="${escapeHtml(entry.id)}"
          >

            <span class="dream-position">
              ${index + 1}
            </span>

            <span class="dream-player-name">
              ${escapeHtml(username)}
              ${isCurrentUser ? "<small>Your team</small>" : ""}
            </span>

            <span class="dream-rating-total">
              ${Number(entry.ratingTotal || 0)}
            </span>

            <span class="dream-points-total">
              ${Number(entry.totalPoints || 0)}
            </span>

          </button>
        `;
      }).join("")}

    </div>
  `;

  dreamLeaderboardContainer
    .querySelectorAll(".dream-leaderboard-row")
    .forEach(row => {
      row.addEventListener("click", () => {
        const id = row.dataset.entryId;

        if (id) {
          window.location.href =
            `dream-team-view.html?id=${encodeURIComponent(id)}`;
        }
      });
    });

  sessionStorage.removeItem(
    "dreamTeamSubmittedUsername"
  );
}

/* =====================================================
   WEEKLY LEADERBOARD
===================================================== */

async function loadWeeklyLeaderboard(
  roundId = dreamWeekSelector?.value || CURRENT_ROUND_ID
) {
  const requestNumber = ++leaderboardRequestNumber;

  showLeaderboardMessage(
    "Loading Dream Team leaderboard..."
  );

  try {
    const allEntries = await getAllEntries();

    if (requestNumber !== leaderboardRequestNumber) {
      return;
    }

    const entries = removeRoundDuplicates(
      allEntries.filter(entry =>
        isSameRound(entry.roundId, roundId) &&
        isCountedEntry(entry)
      )
    );

    renderLeaderboard(
      sortEntries(entries),
      "weekly"
    );

  } catch (error) {
    if (requestNumber !== leaderboardRequestNumber) {
      return;
    }

    console.error(
      "Weekly Dream Team leaderboard error:",
      error
    );

    showLeaderboardMessage(
      "The Dream Team leaderboard could not be loaded. Please try again."
    );
  }
}

/* =====================================================
   SEASON LEADERBOARD
===================================================== */

async function loadSeasonLeaderboard() {
  const requestNumber = ++leaderboardRequestNumber;

  showLeaderboardMessage(
    "Loading the Dream Team season leaderboard..."
  );

  try {
    const allEntries = await getAllEntries();

    if (requestNumber !== leaderboardRequestNumber) {
      return;
    }

    const entries = removeRoundDuplicates(
      allEntries.filter(isCountedEntry)
    );

    const totalsByUser = new Map();

    for (const entry of entries) {
      const key = getEntryUserKey(entry);
      const week = getWeekNumber(entry.roundId);

      const existing = totalsByUser.get(key) || {
        id: entry.id,
        uid: entry.uid || "",
        username:
          entry.username || "ScoreCast24 Player",
        totalPoints: 0,
        ratingTotalSum: 0,
        weeksPlayed: 0,
        latestWeek: 0
      };

      existing.totalPoints += getEntryPoints(entry);

      existing.ratingTotalSum +=
        Number(entry.ratingTotal || 0);

      existing.weeksPlayed++;

      if (week >= existing.latestWeek) {
        existing.latestWeek = week;
        existing.id = entry.id;

        existing.username =
          entry.username || existing.username;
      }

      totalsByUser.set(key, existing);
    }

    const seasonEntries =
      [...totalsByUser.values()].map(entry => ({
        ...entry,

        ratingTotal: entry.weeksPlayed
          ? Math.round(
              entry.ratingTotalSum / entry.weeksPlayed
            )
          : 0
      }));

    renderLeaderboard(
      sortEntries(seasonEntries),
      "season"
    );

  } catch (error) {
    if (requestNumber !== leaderboardRequestNumber) {
      return;
    }

    console.error(
      "Season Dream Team leaderboard error:",
      error
    );

    showLeaderboardMessage(
      "The season leaderboard could not be loaded. Please try again."
    );
  }
}

/* =====================================================
   TAB EVENTS
===================================================== */

function showWeeklyTab() {
  activeMode = "weekly";

  seasonDreamLeaderboardTab
    ?.classList.remove("active");

  loadWeeklyLeaderboard();
}

function showSeasonTab() {
  activeMode = "season";

  seasonDreamLeaderboardTab
    ?.classList.add("active");

  loadSeasonLeaderboard();
}

seasonDreamLeaderboardTab?.addEventListener(
  "click",
  showSeasonTab
);

dreamWeekSelector?.addEventListener(
  "change",
  showWeeklyTab
);

/* =====================================================
   VIEW MY DREAM TEAM
===================================================== */

async function setupViewMyDreamTeam(user) {
  if (!viewMyDreamTeamBtn) return;

  if (!user) {
    viewMyDreamTeamBtn.href = "index.html";

    viewMyDreamTeamBtn.textContent =
      "Log In to View My Dream Team";

    return;
  }

  viewMyDreamTeamBtn.textContent =
    "Loading My Dream Team...";

  viewMyDreamTeamBtn.removeAttribute("href");

  try {
    const allEntries = await getAllEntries();

    const entries = removeRoundDuplicates(
      allEntries.filter(entry =>
        isSameRound(entry.roundId, CURRENT_ROUND_ID) &&
        isCountedEntry(entry) &&
        (
          entry.uid === user.uid ||
          String(entry.id || "").endsWith(`_${user.uid}`)
        )
      )
    );

    const userEntry = entries[0];

    if (!userEntry) {
      viewMyDreamTeamBtn.removeAttribute("href");

      viewMyDreamTeamBtn.textContent =
        `No Week ${CURRENT_WEEK_NUMBER} Team Submitted`;

      return;
    }

    viewMyDreamTeamBtn.href =
      `dream-team-view.html?id=${encodeURIComponent(userEntry.id)}`;

    viewMyDreamTeamBtn.textContent =
      "View My Dream Team";

  } catch (error) {
    console.error(
      "View My Dream Team error:",
      error
    );

    viewMyDreamTeamBtn.removeAttribute("href");

    viewMyDreamTeamBtn.textContent =
      "Dream Team Unavailable";
  }
}

/* =====================================================
   LOGIN AND STARTUP
===================================================== */

setupWeekSelector();

onAuthStateChanged(auth, user => {
  setupViewMyDreamTeam(user);

  if (activeMode === "season") {
    loadSeasonLeaderboard();
  } else {
    loadWeeklyLeaderboard(
      dreamWeekSelector?.value || CURRENT_ROUND_ID
    );
  }
});

/* =====================================================
   REFRESH WHEN RETURNING TO PAGE
===================================================== */

window.addEventListener("pageshow", event => {
  if (!event.persisted) return;

  if (activeMode === "season") {
    loadSeasonLeaderboard();
  } else {
    loadWeeklyLeaderboard();
  }
});