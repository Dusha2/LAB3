import { CONFIG } from "./config.js";
import { GpsWebSocketClient } from "./wsClient.js";
import {
  solveAnalytical,
  solveNumerical,
  pickInitialGuess,
  computeLoss,
} from "./math.js";
import { GpsVisualizer } from "./visualizer.js";
import { MetricsTracker } from "./metrics.js";

const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const toggleConnBtn = document.getElementById("toggleConnBtn");
const spreadInfo = document.getElementById("spreadInfo");

const chkCircles = document.getElementById("chkCircles");
const chkTrails = document.getElementById("chkTrails");
const chkZoom = document.getElementById("chkZoom");
const clearTrailBtn = document.getElementById("clearTrailBtn");
const thresholdInput = document.getElementById("thresholdInput");

const analyticalCoords = document.getElementById("analyticalCoords");
const analyticalMeta = document.getElementById("analyticalMeta");
const numericalCoords = document.getElementById("numericalCoords");
const numericalMeta = document.getElementById("numericalMeta");
const diffBadge = document.getElementById("diffBadge");

const packetsStat = document.getElementById("packetsStat");
const acceptedStat = document.getElementById("acceptedStat");
const satTableBody = document.getElementById("satTableBody");

const timerLabel = document.getElementById("timerLabel");
const resetMetricsBtn = document.getElementById("resetMetricsBtn");

const mAnAvgStep = document.getElementById("mAnAvgStep");
const mNumAvgStep = document.getElementById("mNumAvgStep");
const mAnMaxStep = document.getElementById("mAnMaxStep");
const mNumMaxStep = document.getElementById("mNumMaxStep");
const mAnJitter = document.getElementById("mAnJitter");
const mNumJitter = document.getElementById("mNumJitter");
const mAnRms = document.getElementById("mAnRms");
const mNumRms = document.getElementById("mNumRms");
const mAnBad = document.getElementById("mAnBad");
const mAvgDiff = document.getElementById("mAvgDiff");
const mMaxDiff = document.getElementById("mMaxDiff");

const visualizer = new GpsVisualizer(document.getElementById("gpsCanvas"));
const metrics = new MetricsTracker();

let isRunning = true;
let lastNumerical = null;

function formatNum(value, digits = 1) {
  return value === null || !Number.isFinite(value)
    ? "—"
    : value.toFixed(digits);
}

function formatDuration(totalSec) {
  const sec = Math.floor(totalSec);
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function renderSatellitesTable(satellites) {
  satTableBody.innerHTML = satellites
    .map(
      (sat, idx) => `
      <tr>
        <td>S${idx + 1}</td>
        <td>${sat.id.slice(0, 8)}…</td>
        <td>${sat.x.toFixed(2)}</td>
        <td>${sat.y.toFixed(2)}</td>
        <td>${sat.distanceKm.toFixed(3)}</td>
      </tr>`,
    )
    .join("");
}

function renderMetrics(summary) {
  timerLabel.textContent = `${formatDuration(summary.elapsedSec)} (${summary.totalFrames} кадрів)`;

  mAnAvgStep.textContent = formatNum(summary.analytical.avgStepM, 1);
  mNumAvgStep.textContent = formatNum(summary.numerical.avgStepM, 1);

  mAnMaxStep.textContent = formatNum(summary.analytical.maxStepM, 1);
  mNumMaxStep.textContent = formatNum(summary.numerical.maxStepM, 1);

  mAnJitter.textContent = formatNum(summary.analytical.jitterM, 1);
  mNumJitter.textContent = formatNum(summary.numerical.jitterM, 1);

  mAnRms.textContent = formatNum(summary.analytical.rmsResidualM, 1);
  mNumRms.textContent = formatNum(summary.numerical.rmsResidualM, 1);

  mAnBad.textContent = `${summary.analyticalUnstable} / ${summary.analyticalOutOfBounds}`;

  mAvgDiff.textContent = `Середня різниця: ${formatNum(summary.avgDiffM, 1)} м`;
  mMaxDiff.textContent = `Макс. різниця: ${formatNum(summary.maxDiffM, 1)} м`;
}

const client = new GpsWebSocketClient({
  onStatusChange: (state, message) => {
    statusBadge.className = `status-badge ${state}`;
    statusText.textContent = message;
  },
  onPacket: (_record, stats) => {
    packetsStat.textContent = `Пакетів: ${stats.packetsReceived}`;
    acceptedStat.textContent = `Прийнято: ${stats.snapshotsAccepted} | Відкинуто: ${stats.snapshotsRejectedBySpread}`;
  },
  onSnapshot: ({ satellites, spreadMs, timestamp, stats }) => {
    const analytical = solveAnalytical(satellites);
    const analyticalLoss = analytical.valid
      ? computeLoss(analytical.x, analytical.y, satellites)
      : null;

    const guess = pickInitialGuess(analytical, lastNumerical, satellites);
    const numerical = solveNumerical(satellites, guess);
    lastNumerical = numerical;

    visualizer.update({ satellites, analytical, numerical });

    spreadInfo.textContent = `Розкид часу: ${spreadMs.toFixed(0)} / ${client.maxSpreadMs} мс`;
    packetsStat.textContent = `Пакетів: ${stats.packetsReceived}`;
    acceptedStat.textContent = `Прийнято: ${stats.snapshotsAccepted} | Відкинуто: ${stats.snapshotsRejectedBySpread}`;

    if (analytical.valid) {
      analyticalCoords.textContent = `(${analytical.x.toFixed(2)}, ${analytical.y.toFixed(2)}) км`;
      analyticalMeta.textContent = `L = ${analyticalLoss.toFixed(4)} | det = ${analytical.determinant.toFixed(0)}`;

      const diffM =
        Math.hypot(analytical.x - numerical.x, analytical.y - numerical.y) *
        1000;
      diffBadge.textContent = `Δ між методами: ${diffM.toFixed(0)} м`;
    } else {
      analyticalCoords.textContent = "Нестійкий";
      analyticalMeta.textContent = analytical.reason || "Колінеарні супутники";
      diffBadge.textContent = "Δ між методами: —";
    }

    numericalCoords.textContent = `(${numerical.x.toFixed(2)}, ${numerical.y.toFixed(2)}) км`;
    numericalMeta.textContent = `L = ${numerical.loss.toFixed(4)} | ітер: ${numerical.iterations} (${guess.source})`;

    renderSatellitesTable(satellites);

    metrics.record({ analytical, analyticalLoss, numerical, timestamp });
    renderMetrics(metrics.getSummary(timestamp));
  },
});

toggleConnBtn.addEventListener("click", () => {
  if (isRunning) {
    client.disconnect();
    isRunning = false;
    toggleConnBtn.textContent = "Відновити";
    toggleConnBtn.classList.remove("btn-primary");
  } else {
    client.connect();
    isRunning = true;
    toggleConnBtn.textContent = "Пауза";
    toggleConnBtn.classList.add("btn-primary");
  }
});

chkCircles.addEventListener("change", () => {
  visualizer.setOptions({ showCircles: chkCircles.checked });
});

chkTrails.addEventListener("change", () => {
  visualizer.setOptions({ showTrails: chkTrails.checked });
});

chkZoom.addEventListener("change", () => {
  visualizer.setOptions({ zoomToObject: chkZoom.checked });
});

clearTrailBtn.addEventListener("click", () => {
  visualizer.clearTrails();
});

resetMetricsBtn.addEventListener("click", () => {
  metrics.reset();
  renderMetrics(metrics.getSummary(null));
});

thresholdInput.value = CONFIG.MAX_TIME_SPREAD_MS;
thresholdInput.addEventListener("change", () => {
  const val = Number(thresholdInput.value);
  if (Number.isFinite(val) && val >= 100 && val <= 5000) {
    client.setMaxSpreadMs(val);
  }
});

client.connect();
