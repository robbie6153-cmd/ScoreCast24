import { db } from "./firebase.js?v=107";
import { requireLogin } from "./auth.js?v=110";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-firestore.js";
import { resultsByRound } from "./results.js?v=5";

const currentRound = "English League Week 14";
const homePreviewRound = "English League Week 13";
const submittedStorageKey = `scorecast24Submitted-${currentRound}`;
const roundClosed = false;

const PL = "Premier League";
const CH = "Championship";

// Keep these fixture IDs fixed when entering Week 14 results.
const fixtures = [
  [1, "2026-12-11T20:00:00Z", CH, "Bolton Wanderers", "Wrexham"],
  [2, "2026-12-12T12:30:00Z", CH, "Preston North End", "Middlesbrough"],
  [3, "2026-12-12T12:30:00Z", CH, "Queens Park Rangers", "Watford"],
  [4, "2026-12-12T12:30:00Z", CH, "Stoke City", "West Bromwich Albion"],
  [5, "2026-12-12T15:00:00Z", PL, "Fulham", "Brentford"],
  [6, "2026-12-12T15:00:00Z", PL, "Ipswich Town", "Newcastle United"],
  [7, "2026-12-12T15:00:00Z", PL, "Liverpool", "Leeds United"],
  [8, "2026-12-12T15:00:00Z", CH, "Blackburn Rovers", "Derby County"],
  [9, "2026-12-12T15:00:00Z", CH, "Cardiff City", "Southampton"],
  [10, "2026-12-12T15:00:00Z", CH, "Charlton Athletic", "Swansea City"],
  [11, "2026-12-12T15:00:00Z", CH, "Portsmouth", "Birmingham City"],
  [12, "2026-12-12T15:00:00Z", CH, "Sheffield United", "Burnley"],
  [13, "2026-12-12T15:00:00Z", CH, "West Ham United", "Bristol City"],
  [14, "2026-12-12T15:00:00Z", CH, "Wolverhampton Wanderers", "Millwall"],
  [15, "2026-12-12T17:30:00Z", PL, "Manchester City", "Chelsea"],
  [16, "2026-12-13T14:00:00Z", PL, "Arsenal", "AFC Bournemouth"],
  [17, "2026-12-13T14:00:00Z", PL, "Brighton & Hove Albion", "Everton"],
  [18, "2026-12-13T14:00:00Z", PL, "Sunderland", "Nottingham Forest"],
  [19, "2026-12-13T14:00:00Z", CH, "Lincoln City", "Norwich City"],
  [20, "2026-12-13T16:30:00Z", PL, "Coventry City", "Aston Villa"],
  [21, "2026-12-13T19:00:00Z", PL, "Crystal Palace", "Manchester United"],
  [22, "2026-12-14T20:00:00Z", PL, "Hull City", "Tottenham Hotspur"]
].map(([id, kickoff, group, home, away]) => ({
  id: String(id),
  kickoff: Date.parse(kickoff),
  group,
  home,
  away
}));

// Week 13 fixtures in their original scoring ID order.
const homePreviewFixtures = [
  ["Coventry City", "Ipswich Town"],
  ["Chelsea", "Crystal Palace"],
  ["Hull City", "Nottingham Forest"],
  ["Liverpool", "Sunderland"],
  ["Manchester City", "Leeds United"],
  ["AFC Bournemouth", "Brighton & Hove Albion"],
  ["Aston Villa", "Everton"],
  ["Brentford", "Arsenal"],
  ["Newcastle United", "Manchester United"],
  ["Tottenham Hotspur", "Fulham"],
  ["Chelsea", "Liverpool"],
  ["Aston Villa", "Crystal Palace"],
  ["AFC Bournemouth", "Hull City"],
  ["Manchester United", "Coventry City"],
  ["Leeds United", "Ipswich Town"],
  ["Nottingham Forest", "Brighton & Hove Albion"],
  ["Brentford", "Manchester City"],
  ["Everton", "Fulham"],
  ["Newcastle United", "Sunderland"],
  ["Tottenham Hotspur", "Arsenal"]
];

const getElement = id => document.getElementById(id);

const homePage = getElement("homePage");
const predictionsPage = getElement("predictionsPage");
const startGameBtn = getElement("startGameBtn");
const submitPredictionsBtn = getElement("submitPredictionsBtn");
const fixturesContainer = getElement("fixturesContainer");
const homeLeaderboardPreview = getElement("homeLeaderboardPreview");
const homeFixturesPreview = getElement("homeFixturesPreview");
const countdownBox = getElement("weekOneCountdown");
const leaderboardPage = "leaderboard.html";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

let checkingEntry = false;
let submittingEntry = false;
let refreshingHome = false;

function fixtureIsLocked(fixture, now = Date.now()) {
  return roundClosed || now >= fixture.kickoff;
}

function predictionsAreClosed(now = Date.now()) {
  return fixtures.every(fixture => fixtureIsLocked(fixture, now));
}

function getPredictionRef(username) {
  const cleanUsername = username.trim().toLowerCase().replace(/\s+/g, "-");
  const cleanRound = currentRound.toLowerCase().replace(/\s+/g, "-");

  return doc(db, "scorecast24_predictions", `${cleanUsername}-${cleanRound}`);
}

function getUsername() {
  const username = localStorage.getItem("scorecast24Username");
  if (username && username.trim().length >= 2) return username;

  window.location.href = "username.html";
  return null;
}

function showPredictions(show = true) {
  homePage?.classList.toggle("hidden", show);
  predictionsPage?.classList.toggle("hidden", !show);
}

function finishEntry(message) {
  localStorage.setItem(submittedStorageKey, "true");
  alert(message);
  window.location.href = leaderboardPage;
}

function updateFixtureLocks(now) {
  if (!fixturesContainer) return;

  for (const fixture of fixtures) {
    if (!fixtureIsLocked(fixture, now)) continue;

    const card = fixturesContainer.querySelector(`[data-fixture-id="${fixture.id}"]`);
    if (!card || card.dataset.locked) continue;

    card.dataset.locked = "true";

    card.querySelectorAll(".score-input").forEach(input => {
      input.disabled = true;
      input.value = "";
      input.placeholder = "—";
    });

    card.querySelector(".fixture-date").append(" · 🔒 Predictions closed");
  }
}

function renderFixtures() {
  if (!fixturesContainer) return;

  const heading = document.createElement("h2");
  heading.textContent = "Week 14 Fixtures — 11–14 December";
  heading.style.textAlign = "center";
  heading.style.margin = "25px 0 15px";
  fixturesContainer.replaceChildren(heading);

  for (const fixture of fixtures) {
    const card = document.createElement("div");
    card.className = "fixture-card";
    card.dataset.fixtureId = fixture.id;

    card.innerHTML = `
      <div class="fixture-teams">
        <div class="team-name"></div>
        <input class="score-input" type="number" min="0"
               id="home-${fixture.id}" placeholder="0">
        <div class="vs">v</div>
        <input class="score-input" type="number" min="0"
               id="away-${fixture.id}" placeholder="0">
        <div class="team-name"></div>
      </div>
      <div class="fixture-date"></div>
    `;

    const [homeTeam, awayTeam] = card.querySelectorAll(".team-name");
    homeTeam.textContent = fixture.home;
    awayTeam.textContent = fixture.away;

    card.querySelector(".fixture-date").textContent =
      `${dateFormat.format(fixture.kickoff)} · ${fixture.group}`;

    fixturesContainer.appendChild(card);
  }

  updateFixtureLocks(Date.now());
}

function readPredictions(now) {
  const predictions = [];

  for (const fixture of fixtures) {
    const prediction = {
      fixtureId: fixture.id,
      home: fixture.home,
      away: fixture.away,
      predictedHome: null,
      predictedAway: null,
      void: fixtureIsLocked(fixture, now)
    };

    if (!prediction.void) {
      const home = getElement(`home-${fixture.id}`)?.valueAsNumber;
      const away = getElement(`away-${fixture.id}`)?.valueAsNumber;

      if (
        !Number.isSafeInteger(home) ||
        !Number.isSafeInteger(away) ||
        home < 0 ||
        away < 0
      ) {
        alert(`Enter two non-negative whole-number scores for ${fixture.home} v ${fixture.away}.`);
        return null;
      }

      prediction.predictedHome = home;
      prediction.predictedAway = away;
    }

    predictions.push(prediction);
  }

  return predictions;
}

async function checkEntry(ref) {
  let timeout;

  try {
    const snapshot = await Promise.race([
      getDoc(ref),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Entry check timed out")), 12000);
      })
    ]);

    return snapshot.exists();
  } finally {
    clearTimeout(timeout);
  }
}

getElement("backHomeBtn")?.addEventListener("click", () => showPredictions(false));

startGameBtn?.addEventListener("click", async () => {
  if (checkingEntry || !requireLogin()) return;

  if (predictionsAreClosed()) {
    alert("Week 14 predictions are now closed.");
    return;
  }

  const username = getUsername();
  if (!username) return;

  checkingEntry = true;
  updatePredictionsCountdown();

  try {
    if (await checkEntry(getPredictionRef(username))) {
      finishEntry("You have already submitted predictions for Week 14.");
      return;
    }

    if (predictionsAreClosed()) {
      alert("Week 14 predictions are now closed.");
      return;
    }

    alert(
      "WEEK 14 — 11–14 DECEMBER\n\n" +
      "Bolton Wanderers v Wrexham closes at 8pm on Friday 11 December. " +
      "Every other match stays open until its own kick-off.\n\n" +
      "You can submit one entry. Fixtures that have kicked off are void for new entries."
    );

    if (predictionsAreClosed()) {
      alert("Week 14 predictions are now closed.");
      return;
    }

    renderFixtures();
    showPredictions();
  } catch (error) {
    console.error("Entry check failed:", error);
    alert("We could not check your existing entry. Please check your connection and try again.");
  } finally {
    checkingEntry = false;
    updatePredictionsCountdown();
  }
});

submitPredictionsBtn?.addEventListener("click", async () => {
  if (submittingEntry) return;

  const now = Date.now();

  if (predictionsAreClosed(now)) {
    alert("Week 14 predictions are now closed.");
    return;
  }

  const username = getUsername();
  if (!username) return;

  const enteredPredictions = readPredictions(now);
  if (!enteredPredictions) return;

  submittingEntry = true;
  submitPredictionsBtn.textContent = "Submitting...";
  updatePredictionsCountdown();

  try {
    const ref = getPredictionRef(username);

    const outcome = await runTransaction(db, async transaction => {
      const entry = await transaction.get(ref);
      if (entry.exists()) return "existing";

      // Recheck kick-off times after the read and on any transaction retry.
      const checkedAt = Date.now();
      const predictions = enteredPredictions.map((prediction, index) => {
        if (!fixtureIsLocked(fixtures[index], checkedAt)) return prediction;

        return {
          ...prediction,
          predictedHome: null,
          predictedAway: null,
          void: true
        };
      });

      if (predictions.every(prediction => prediction.void)) return "closed";

      transaction.set(ref, {
        username,
        predictions,
        round: currentRound,
        submittedAt: serverTimestamp(),
        status: "Score pending match results",
        points: null
      });

      return "submitted";
    });

    if (outcome === "closed") {
      alert("All remaining fixtures have now closed.");
    } else {
      finishEntry(outcome === "existing"
        ? "You have already submitted predictions for Week 14."
        : "Week 14 predictions submitted!");
    }
  } catch (error) {
    console.error("Submission failed:", error);
    alert("Submission failed:\n\n" + error.message);
  } finally {
    submittingEntry = false;
    submitPredictionsBtn.textContent = "Submit Predictions";
    updatePredictionsCountdown();
  }
});

getElement("premierLeagueBtn")?.addEventListener("click", () => {
  if (requireLogin()) window.location.href = "index2.html";
});

getElement("dreamTeamBtn")?.addEventListener("click", () => {
  if (!requireLogin()) return;
});

function getResultType(home, away) {
  if (home > away) return "home";
  if (away > home) return "away";
  return "draw";
}

function calculatePoints(prediction, result) {
  if (
    prediction.void === true ||
    prediction.predictedHome == null ||
    prediction.predictedAway == null ||
    result?.homeScore == null ||
    result?.awayScore == null
  ) return null;

  const predictedHome = Number(prediction.predictedHome);
  const predictedAway = Number(prediction.predictedAway);
  const realHome = Number(result.homeScore);
  const realAway = Number(result.awayScore);

  if (predictedHome === realHome && predictedAway === realAway) return 5;

  const actualResult = getResultType(realHome, realAway);

  if (getResultType(predictedHome, predictedAway) !== actualResult) return 0;
  if (actualResult === "draw") return 3;
  if (actualResult === "away") return 2;

  return 1;
}

function previewRow(container, label, value, points = false, clickable = false) {
  const row = document.createElement("div");
  row.className = "preview-row";

  const left = document.createElement("span");
  const right = document.createElement("span");

  left.textContent = label;
  right.textContent = value;

  if (points) right.className = "preview-points";

  if (clickable) {
    row.style.cursor = "pointer";
    row.addEventListener("click", () => {
      window.location.href = leaderboardPage;
    });
  }

  row.append(left, right);
  container.appendChild(row);
}

function getHomeRoundResults(snapshot) {
  const finishedStatuses = new Set(["FT", "AET", "PEN"]);
  const results = {};

  snapshot?.forEach(docSnap => {
    const data = docSnap.data();
    const fixtureId = String(data.fixtureId ?? "").trim();
    const status = String(data.status ?? "").trim().toUpperCase();

    if (fixtureId && finishedStatuses.has(status)) {
      results[fixtureId] = data;
    }
  });

  for (const [id, result] of Object.entries(resultsByRound[homePreviewRound] || {})) {
    if (result?.homeScore != null && result?.awayScore != null) {
      results[id] = result;
    }
  }

  return results;
}

function renderHomeLeaderboardPreview(snapshot, results) {
  if (!homeLeaderboardPreview) return;

  const rows = [];

  snapshot.forEach(docSnap => {
    const data = docSnap.data();
    const predictions = Array.isArray(data.predictions) ? data.predictions : [];

    let points = null;
    let exactScores = 0;

    for (const prediction of predictions) {
      const score = calculatePoints(prediction, results[String(prediction.fixtureId)]);
      if (score === null) continue;

      points = (points ?? 0) + score;
      if (score === 5) exactScores += 1;
    }

    rows.push({
      username: data.username || "?????",
      points,
      exactScores,
      submittedAt: data.submittedAt?.toMillis?.() ??
        (typeof data.submittedAt?.seconds === "number"
          ? data.submittedAt.seconds * 1000
          : Infinity)
    });
  });

  rows.sort((a, b) =>
    (b.points ?? -1) - (a.points ?? -1) ||
    b.exactScores - a.exactScores ||
    a.submittedAt - b.submittedAt ||
    a.username.localeCompare(b.username)
  );

  homeLeaderboardPreview.replaceChildren();

  if (!rows.length) {
    previewRow(homeLeaderboardPreview, "No Week 13 entries", "Pending", true);
    return;
  }

  rows.slice(0, 3).forEach((row, index) => {
    previewRow(
      homeLeaderboardPreview,
      `${index + 1}. ${row.username}`,
      row.points == null ? "Pending" : `${row.points} pts`,
      true,
      true
    );
  });
}

function renderHomeFixturesPreview(results) {
  if (!homeFixturesPreview) return;

  homeFixturesPreview.replaceChildren();
  let shown = 0;

  for (let index = homePreviewFixtures.length - 1; index >= 0 && shown < 3; index -= 1) {
    const result = results[String(index + 1)];
    if (result?.homeScore == null || result?.awayScore == null) continue;

    const [home, away] = homePreviewFixtures[index];

    previewRow(
      homeFixturesPreview,
      `${home} ${result.homeScore}-${result.awayScore} ${away}`,
      shown === 0 ? "Latest" : "›",
      false,
      true
    );

    shown += 1;
  }

  if (!shown) previewRow(homeFixturesPreview, "No results yet", "—");
}

async function refreshHomeLiveData() {
  if (refreshingHome || (!homeLeaderboardPreview && !homeFixturesPreview)) return;

  refreshingHome = true;

  try {
    const resultsQuery = query(
      collection(db, "scorecast24_results"),
      where("round", "==", homePreviewRound)
    );
    const predictionsQuery = query(
      collection(db, "scorecast24_predictions"),
      where("round", "==", homePreviewRound)
    );
    const [results, entries] = await Promise.allSettled([
      getDocs(resultsQuery),
      homeLeaderboardPreview ? getDocs(predictionsQuery) : null
    ]);

    if (results.status === "rejected") {
      console.error("Home results failed:", results.reason);
    }

    const roundResults = getHomeRoundResults(results.value);
    renderHomeFixturesPreview(roundResults);

    if (entries.status === "fulfilled") {
      renderHomeLeaderboardPreview(entries.value, roundResults);
    } else {
      console.error("Home leaderboard failed:", entries.reason);
      homeLeaderboardPreview.replaceChildren();
      previewRow(homeLeaderboardPreview, "Could not load", "—", true);
    }
  } finally {
    refreshingHome = false;
  }
}

const menuToggle = getElement("menuToggle");
const dropdownMenu = getElement("dropdownMenu");

if (menuToggle && dropdownMenu) {
  menuToggle.addEventListener("click", () => dropdownMenu.classList.toggle("hidden"));

  document.addEventListener("click", event => {
    if (!menuToggle.contains(event.target) && !dropdownMenu.contains(event.target)) {
      dropdownMenu.classList.add("hidden");
    }
  });
}

function updatePredictionsCountdown() {
  const now = Date.now();
  const remaining = fixtures.filter(fixture => !fixtureIsLocked(fixture, now)).length;
  const closed = remaining === 0;
  const locked = fixtures.length - remaining;

  if (countdownBox) {
    countdownBox.innerHTML = closed
      ? "<strong>Week 14 predictions are now closed.</strong>"
      : `
        <strong>Week 14 predictions are now open!</strong><br><br>
        11–14 December 2026 · Premier League and Championship<br><br>
        ${locked === 0
          ? "Bolton Wanderers v Wrexham opens the round on Friday at 8pm."
          : `${remaining} ${remaining === 1 ? "fixture remains" : "fixtures remain"} open.`}<br>
        <strong>Each match closes at kick-off.</strong>
        ${locked > 0
          ? `<br>${locked} ${locked === 1 ? "fixture is" : "fixtures are"} void for new entries.`
          : ""}
      `;
  }

  if (startGameBtn) {
    startGameBtn.disabled = closed || checkingEntry;
    startGameBtn.textContent = closed
      ? "Predictions Closed"
      : checkingEntry ? "Checking your entry..." : "Submit Your Score Predictions Now!";
  }

  if (submitPredictionsBtn) {
    submitPredictionsBtn.disabled = closed || submittingEntry;
  }

  updateFixtureLocks(now);
}

let deferredPrompt;
const installBtn = getElement("installBtn");

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredPrompt = event;
  if (installBtn) installBtn.style.display = "block";
});

installBtn?.addEventListener("click", async () => {
  if (!deferredPrompt) return;

  const prompt = deferredPrompt;
  deferredPrompt = null;
  installBtn.style.display = "none";
  await prompt.prompt();
});

showPredictions(false);
updatePredictionsCountdown();

if (homeLeaderboardPreview) {
  homeLeaderboardPreview.textContent = "Loading standings...";
}

refreshHomeLiveData();

setInterval(updatePredictionsCountdown, 1000);
setInterval(refreshHomeLiveData, 60000);