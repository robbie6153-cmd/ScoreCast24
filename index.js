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
import { resultsByRound } from "./results.js?v=6";

const PL = "Premier League";
const CH = "Championship";

function makeRound(week, dates, rows) {
  return {
    week,
    dates,
    name: `English League Week ${week}`,
    fixtures: rows.map(([id, kickoff, group, home, away]) => ({
      id: String(id),
      kickoff: Date.parse(kickoff),
      group,
      home,
      away
    }))
  };
}

const week17 = makeRound(17, "29–30 December 2026", [
  // Premier League — fixtures 1–10
  [1, "2026-12-29T19:30:00Z", PL, "Hull City", "Leeds United"],
  [2, "2026-12-29T19:30:00Z", PL, "Tottenham Hotspur", "Brighton & Hove Albion"],
  [3, "2026-12-29T20:15:00Z", PL, "Everton", "Manchester City"],
  [4, "2026-12-30T19:30:00Z", PL, "Coventry City", "Brentford"],
  [5, "2026-12-30T19:30:00Z", PL, "Crystal Palace", "AFC Bournemouth"],
  [6, "2026-12-30T19:30:00Z", PL, "Fulham", "Arsenal"],
  [7, "2026-12-30T19:30:00Z", PL, "Manchester United", "Sunderland"],
  [8, "2026-12-30T19:30:00Z", PL, "Newcastle United", "Nottingham Forest"],
  [9, "2026-12-30T20:15:00Z", PL, "Aston Villa", "Liverpool"],
  [10, "2026-12-30T20:15:00Z", PL, "Ipswich Town", "Chelsea"],

  // Championship — fixtures 11–22
  [11, "2026-12-29T18:00:00Z", CH, "Wrexham", "Blackburn Rovers"],
  [12, "2026-12-29T19:45:00Z", CH, "Bristol City", "Stoke City"],
  [13, "2026-12-29T19:45:00Z", CH, "Burnley", "Lincoln City"],
  [14, "2026-12-29T19:45:00Z", CH, "Derby County", "Sheffield United"],
  [15, "2026-12-29T19:45:00Z", CH, "Middlesbrough", "Bolton Wanderers"],
  [16, "2026-12-29T19:45:00Z", CH, "Millwall", "Portsmouth"],
  [17, "2026-12-29T19:45:00Z", CH, "Norwich City", "Charlton Athletic"],
  [18, "2026-12-29T19:45:00Z", CH, "Swansea City", "Queens Park Rangers"],
  [19, "2026-12-29T19:45:00Z", CH, "Watford", "Wolverhampton Wanderers"],
  [20, "2026-12-29T19:45:00Z", CH, "West Bromwich Albion", "Preston North End"],
  [21, "2026-12-29T20:00:00Z", CH, "Birmingham City", "Cardiff City"],
  [22, "2026-12-29T20:15:00Z", CH, "Southampton", "West Ham United"]
]);

const week18 = makeRound(18, "1–3 January 2027", [
  // Premier League — fixtures 1–10
  [1, "2027-01-01T20:00:00Z", PL, "Leeds United", "Everton"],
  [2, "2027-01-02T12:30:00Z", PL, "Brighton & Hove Albion", "Manchester United"],
  [3, "2027-01-02T15:00:00Z", PL, "Arsenal", "Ipswich Town"],
  [4, "2027-01-02T15:00:00Z", PL, "Brentford", "Crystal Palace"],
  [5, "2027-01-02T15:00:00Z", PL, "Liverpool", "Coventry City"],
  [6, "2027-01-02T15:00:00Z", PL, "Nottingham Forest", "Fulham"],
  [7, "2027-01-02T15:00:00Z", PL, "Sunderland", "Hull City"],
  [8, "2027-01-02T17:30:00Z", PL, "AFC Bournemouth", "Aston Villa"],
  [9, "2027-01-03T14:00:00Z", PL, "Chelsea", "Newcastle United"],
  [10, "2027-01-03T16:30:00Z", PL, "Manchester City", "Tottenham Hotspur"],

  // Championship — fixtures 11–22
  [11, "2027-01-01T12:30:00Z", CH, "Millwall", "Wolverhampton Wanderers"],
  [12, "2027-01-01T15:00:00Z", CH, "Birmingham City", "Portsmouth"],
  [13, "2027-01-01T15:00:00Z", CH, "Bristol City", "West Ham United"],
  [14, "2027-01-01T15:00:00Z", CH, "Derby County", "Blackburn Rovers"],
  [15, "2027-01-01T15:00:00Z", CH, "Middlesbrough", "Preston North End"],
  [16, "2027-01-01T15:00:00Z", CH, "Norwich City", "Lincoln City"],
  [17, "2027-01-01T15:00:00Z", CH, "Southampton", "Cardiff City"],
  [18, "2027-01-01T15:00:00Z", CH, "Swansea City", "Charlton Athletic"],
  [19, "2027-01-01T15:00:00Z", CH, "Watford", "Queens Park Rangers"],
  [20, "2027-01-01T15:00:00Z", CH, "West Bromwich Albion", "Stoke City"],
  [21, "2027-01-01T15:00:00Z", CH, "Wrexham", "Bolton Wanderers"],
  [22, "2027-01-01T17:30:00Z", CH, "Burnley", "Sheffield United"]
]);

const entryRounds = [week17, week18];
const homePreviewRound = "English League Week 16";
const leaderboardPage = "leaderboard.html";

// Week 16 fixtures in their original scoring ID order.
const homePreviewFixtures = [
  ["Aston Villa", "Leeds United"],
  ["Everton", "Sunderland"],
  ["Fulham", "Brighton & Hove Albion"],
  ["Ipswich Town", "Brentford"],
  ["Tottenham Hotspur", "AFC Bournemouth"],
  ["Hull City", "Liverpool"],
  ["Newcastle United", "Manchester City"],
  ["Coventry City", "Chelsea"],
  ["Manchester United", "Nottingham Forest"],
  ["Crystal Palace", "Arsenal"],
  ["Bolton Wanderers", "Burnley"],
  ["Sheffield United", "Middlesbrough"],
  ["Blackburn Rovers", "Birmingham City"],
  ["Cardiff City", "Millwall"],
  ["Charlton Athletic", "Southampton"],
  ["Lincoln City", "West Bromwich Albion"],
  ["Portsmouth", "Watford"],
  ["Preston North End", "Derby County"],
  ["Queens Park Rangers", "Bristol City"],
  ["Stoke City", "Wrexham"],
  ["West Ham United", "Norwich City"],
  ["Wolverhampton Wanderers", "Swansea City"]
];

const previewResultOrder = [
  10, 9, 8, 7, 6, 2, 3, 4, 5, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 1, 11, 12
];

const getElement = id => document.getElementById(id);

const homePage = getElement("homePage");
const predictionsPage = getElement("predictionsPage");
const startGameBtn = getElement("startGameBtn");
const submitPredictionsBtn = getElement("submitPredictionsBtn");
const backHomeBtn = getElement("backHomeBtn");
const fixturesContainer = getElement("fixturesContainer");
const homeLeaderboardPreview = getElement("homeLeaderboardPreview");
const homeFixturesPreview = getElement("homeFixturesPreview");
const countdownBox = getElement("weekOneCountdown");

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

let activeRound = null;
let checkingEntry = false;
let submittingEntry = false;
let refreshingHome = false;
let countdownMarkup = "";

function fixtureIsLocked(fixture, now) {
  return now >= fixture.kickoff;
}

function predictionsAreClosed(round, now = Date.now()) {
  return round.fixtures.every(fixture => fixtureIsLocked(fixture, now));
}

function getPredictionRef(username, round) {
  const cleanUsername = username.trim().toLowerCase().replace(/\s+/g, "-");
  const cleanRound = round.name.toLowerCase().replace(/\s+/g, "-");
  return doc(db, "scorecast24_predictions", `${cleanUsername}-${cleanRound}`);
}

function getUsername() {
  const username = localStorage.getItem("scorecast24Username");
  if (username && username.trim().length >= 2) return username;

  window.location.href = "username.html";
  return null;
}

function showPredictions(show) {
  homePage?.classList.toggle("hidden", show);
  predictionsPage?.classList.toggle("hidden", !show);
}

function markSubmitted(round) {
  try {
    localStorage.setItem(`scorecast24Submitted-${round.name}`, "true");
  } catch (error) {
    console.warn("Could not store the submission marker:", error);
  }
}

function updateFixtureLocks(now) {
  if (!activeRound || !fixturesContainer) return;

  for (const fixture of activeRound.fixtures) {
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

function renderFixtures(round, message) {
  if (!fixturesContainer) return;

  const heading = document.createElement("h2");
  heading.textContent = `Week ${round.week} Fixtures — ${round.dates}`;
  heading.style.textAlign = "center";
  heading.style.margin = "25px 0 15px";
  fixturesContainer.replaceChildren(heading);

  if (message) {
    const notice = document.createElement("p");
    notice.textContent = message;
    notice.setAttribute("role", "status");
    notice.style.textAlign = "center";
    fixturesContainer.appendChild(notice);
  }

  for (const fixture of round.fixtures) {
    const card = document.createElement("div");
    card.className = "fixture-card";
    card.dataset.fixtureId = fixture.id;

    card.innerHTML = `
      <div class="fixture-teams">
        <div class="team-name"></div>
        <input class="score-input" type="number" min="0" step="1"
               id="home-${fixture.id}" placeholder="0">
        <div class="vs">v</div>
        <input class="score-input" type="number" min="0" step="1"
               id="away-${fixture.id}" placeholder="0">
        <div class="team-name"></div>
      </div>
      <div class="fixture-date"></div>
    `;

    const [homeTeam, awayTeam] = card.querySelectorAll(".team-name");
    const [homeInput, awayInput] = card.querySelectorAll(".score-input");
    homeTeam.textContent = fixture.home;
    awayTeam.textContent = fixture.away;
    homeInput.setAttribute("aria-label", `${fixture.home} predicted goals`);
    awayInput.setAttribute("aria-label", `${fixture.away} predicted goals`);

    card.querySelector(".fixture-date").textContent =
      `${dateFormat.format(fixture.kickoff)} · ${fixture.group}`;

    fixturesContainer.appendChild(card);
  }

  updateFixtureLocks(Date.now());
}

function readPredictions(round, now) {
  const predictions = [];

  for (const fixture of round.fixtures) {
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

async function openNextRound(username, rounds, message = "") {
  let notice = message;

  for (const round of rounds) {
    if (predictionsAreClosed(round)) continue;

    if (await checkEntry(getPredictionRef(username, round))) {
      markSubmitted(round);
      notice = `${notice} You have already entered Week ${round.week}.`.trim();
      continue;
    }

    if (predictionsAreClosed(round)) continue;

    activeRound = round;
    renderFixtures(round, notice);
    showPredictions(true);
    window.scrollTo(0, 0);
    return;
  }

  alert(notice || "Predictions are closed for Weeks 17 and 18.");
  window.location.href = leaderboardPage;
}

backHomeBtn?.addEventListener("click", () => {
  if (checkingEntry || submittingEntry) return;
  activeRound = null;
  showPredictions(false);
  updatePredictionsCountdown();
});

startGameBtn?.addEventListener("click", async event => {
  event.preventDefault();

  if (checkingEntry || submittingEntry || !requireLogin()) return;

  const username = getUsername();
  if (!username) return;

  checkingEntry = true;
  updatePredictionsCountdown();

  try {
    await openNextRound(username, entryRounds);
  } catch (error) {
    console.error("Entry check failed:", error);
    alert("We could not check your existing entry. Please check your connection and try again.");
  } finally {
    checkingEntry = false;
    updatePredictionsCountdown();
  }
});

submitPredictionsBtn?.addEventListener("click", async event => {
  event.preventDefault();

  if (!activeRound || checkingEntry || submittingEntry || !requireLogin()) return;

  const round = activeRound;
  const username = getUsername();
  if (!username) return;

  const now = Date.now();
  const enteredPredictions = readPredictions(round, now);
  if (!enteredPredictions) return;

  submittingEntry = true;
  updatePredictionsCountdown();

  let outcome;

  try {
    const ref = getPredictionRef(username, round);

    outcome = await runTransaction(db, async transaction => {
      const entry = await transaction.get(ref);
      if (entry.exists()) return "existing";

      // Recheck the locks after Firestore reads the entry, including on retries.
      const checkedAt = Date.now();
      const predictions = enteredPredictions.map((prediction, index) => {
        if (!fixtureIsLocked(round.fixtures[index], checkedAt)) return prediction;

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
        round: round.name,
        submittedAt: serverTimestamp(),
        status: "Score pending match results",
        points: null
      });

      return "submitted";
    });

    if (outcome !== "closed") markSubmitted(round);

    const message = {
      submitted: `Week ${round.week} predictions submitted!`,
      existing: `You have already submitted predictions for Week ${round.week}.`,
      closed: `All Week ${round.week} fixtures have now closed.`
    }[outcome];

    if (round === week17) {
      await openNextRound(username, [week18], message);
    } else {
      alert(message);
      window.location.href = leaderboardPage;
    }
  } catch (error) {
    console.error("Prediction entry failed:", error);

    if (outcome !== undefined) {
      activeRound = null;
      showPredictions(false);

      const status = {
        submitted: "Your Week 17 predictions were saved.",
        existing: "Your Week 17 entry is already saved.",
        closed: "Week 17 predictions have closed."
      }[outcome];

      alert(`${status} We could not open Week 18. Use the homepage prediction button to try again.`);
    } else {
      alert(`Submission failed:\n\n${error.message}`);
    }
  } finally {
    submittingEntry = false;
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
    previewRow(homeLeaderboardPreview, "No Week 16 entries", "Pending", true);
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

  for (const id of previewResultOrder) {
    const result = results[id];
    if (result?.homeScore == null || result?.awayScore == null) continue;

    const [home, away] = homePreviewFixtures[id - 1];

    previewRow(
      homeFixturesPreview,
      `${home} ${result.homeScore}-${result.awayScore} ${away}`,
      shown === 0 ? "Latest" : "›",
      false,
      true
    );

    shown += 1;
    if (shown === 3) break;
  }

  if (!shown) previewRow(homeFixturesPreview, "No Week 16 results yet", "—");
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

    if (!homeLeaderboardPreview) return;

    if (entries.status === "fulfilled") {
      renderHomeLeaderboardPreview(entries.value, roundResults);
    } else {
      console.error("Home leaderboard failed:", entries.reason);
      homeLeaderboardPreview.replaceChildren();
      previewRow(homeLeaderboardPreview, "Could not load Week 16 standings", "—", true);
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
  const allClosed = entryRounds.every(round => predictionsAreClosed(round, now));

  if (countdownBox) {
    const markup = entryRounds.map(round => {
      const openFixtures = round.fixtures.filter(fixture => !fixtureIsLocked(fixture, now));
      const remaining = openFixtures.length;

      if (!remaining) {
        return `<strong>Week ${round.week} predictions are closed.</strong>`;
      }

      const next = openFixtures.reduce((earliest, fixture) =>
        fixture.kickoff < earliest.kickoff ? fixture : earliest
      );

      return `
        <strong>Week ${round.week} predictions are open</strong><br>
        ${round.dates} · ${remaining} of ${round.fixtures.length} fixtures open<br>
        Next kick-off: ${next.home} v ${next.away} · ${dateFormat.format(next.kickoff)}
      `;
    }).join("<br><br>") + (allClosed ? "" : "<br><br>Each fixture locks at kick-off.");

    if (markup !== countdownMarkup) {
      countdownBox.innerHTML = markup;
      countdownMarkup = markup;
    }
  }

  if (startGameBtn) {
    startGameBtn.disabled = allClosed || checkingEntry || submittingEntry;
    startGameBtn.textContent = allClosed
      ? "Predictions Closed"
      : checkingEntry ? "Checking your entry..." : "Submit Your Score Predictions Now!";
  }

  if (submitPredictionsBtn) {
    submitPredictionsBtn.disabled =
      !activeRound || checkingEntry || submittingEntry || predictionsAreClosed(activeRound, now);

    submitPredictionsBtn.textContent = submittingEntry
      ? "Submitting..."
      : activeRound ? `Submit Week ${activeRound.week} Predictions` : "Submit Predictions";
  }

  // Keep the weekend reachable if the last midweek match starts while the form is open.
  if (activeRound === week17 && predictionsAreClosed(week17, now) &&
      !predictionsAreClosed(week18, now) && !checkingEntry && !submittingEntry &&
      submitPredictionsBtn) {
    submitPredictionsBtn.disabled = false;
    submitPredictionsBtn.textContent = "Continue to Week 18";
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
  homeLeaderboardPreview.textContent = "Loading Week 16 standings...";
}

refreshHomeLiveData();

setInterval(updatePredictionsCountdown, 1000);
setInterval(refreshHomeLiveData, 60000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updatePredictionsCountdown();
});