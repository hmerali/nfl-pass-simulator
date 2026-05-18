/**
 * NFL Pass Simulator — AP Physics 1 Projectile Motion
 *
 * Kinematics (launch from ground level, no air resistance):
 *   v_x = v * cos(θ)
 *   v_y = v * sin(θ)
 *   x(t) = v_x * t
 *   y(t) = v_y * t - (1/2) * g * t²
 */

const GRAVITY = 9.81; // m/s² — standard Earth gravity for AP Physics 1

// DOM references
const canvas = document.getElementById("field-canvas");
const ctx = canvas.getContext("2d");
const angleSlider = document.getElementById("angle");
const velocitySlider = document.getElementById("velocity");
const distanceSlider = document.getElementById("distance");
const angleValue = document.getElementById("angle-value");
const velocityValue = document.getElementById("velocity-value");
const distanceValue = document.getElementById("distance-value");
const throwBtn = document.getElementById("throw-btn");
const resetBtn = document.getElementById("reset-btn");
const maxHeightEl = document.getElementById("max-height");
const airtimeEl = document.getElementById("airtime");
const rangeEl = document.getElementById("range");
const passResultEl = document.getElementById("pass-result");

// Canvas layout (pixels)
const MARGIN_LEFT = 48;
const MARGIN_RIGHT = 24;
const MARGIN_TOP = 36;
const MARGIN_BOTTOM = 52;
const FIELD_MAX_METERS = 90; // horizontal extent shown on field

// Simulation state
let animating = false;
let animationId = null;
let simTime = 0;
let trajectoryPoints = [];
let computedStats = null;

/**
 * Decompose initial velocity into horizontal and vertical components.
 * θ must be in radians for Math.cos / Math.sin.
 */
function getVelocityComponents(speed, angleDeg) {
  const theta = (angleDeg * Math.PI) / 180;
  return {
    vx: speed * Math.cos(theta),
    vy: speed * Math.sin(theta),
  };
}

/**
 * Position at time t (launch from origin, upward positive y).
 * x(t) = v_x * t
 * y(t) = v_y * t - (1/2) * g * t²  (constant acceleration kinematics)
 */
function positionAtTime(t, vx, vy) {
  return {
    x: vx * t,
    y: vy * t - 0.5 * GRAVITY * t * t,
  };
}

/**
 * Time when projectile returns to ground (y = 0), excluding t = 0.
 * 0 = v_y * t - (1/2) * g * t²  →  t = 2 * v_y / g
 */
function calculateAirtime(vy) {
  if (vy <= 0) return 0;
  return (2 * vy) / GRAVITY;
}

/**
 * Maximum height occurs when vertical velocity is zero: v_y - g*t = 0 → t_peak = v_y/g.
 * h_max = v_y² / (2g)  (from energy or substituting t_peak into y(t))
 */
function calculateMaxHeight(vy) {
  if (vy <= 0) return 0;
  return (vy * vy) / (2 * GRAVITY);
}

/**
 * Horizontal range for a level launch and landing: R = v_x * T = v_x * (2*v_y/g).
 * Equivalent: R = v² sin(2θ) / g
 */
function calculateRange(vx, airtime) {
  return vx * airtime;
}

/**
 * Height when the ball reaches the receiver's horizontal position.
 * Used to judge catchability (ball between ~0.5 m and 3.5 m).
 */
function heightAtDistance(receiverDist, vx, vy) {
  if (vx <= 0) return null;
  const t = receiverDist / vx;
  const pos = positionAtTime(t, vx, vy);
  return pos.y;
}

/**
 * Determine pass outcome vs receiver distance and computed range.
 */
function evaluatePass(range, receiverDist, vx, vy) {
  const CATCH_TOLERANCE = 2; // meters — range within this of receiver = completion
  const CATCH_HEIGHT_MIN = 0.5;
  const CATCH_HEIGHT_MAX = 3.5;

  if (range < receiverDist - CATCH_TOLERANCE) {
    return { text: "Incomplete — short of receiver", className: "result-incomplete" };
  }

  if (range > receiverDist + CATCH_TOLERANCE) {
    return { text: "Incomplete — overthrown", className: "result-overthrown" };
  }

  const catchHeight = heightAtDistance(receiverDist, vx, vy);
  if (catchHeight === null || catchHeight < CATCH_HEIGHT_MIN || catchHeight > CATCH_HEIGHT_MAX) {
    return { text: "Incomplete — uncatchable height", className: "result-incomplete" };
  }

  return { text: "Complete — catch!", className: "result-complete" };
}

/**
 * Precompute physics stats for the current slider values (shown before/after throw).
 */
function computePhysicsStats(angleDeg, speed, receiverDist) {
  const { vx, vy } = getVelocityComponents(speed, angleDeg);
  const airtime = calculateAirtime(vy);
  const maxHeight = calculateMaxHeight(vy);
  const range = calculateRange(vx, airtime);
  const pass = evaluatePass(range, receiverDist, vx, vy);

  return { vx, vy, airtime, maxHeight, range, pass };
}

function updateSliderLabels() {
  angleValue.textContent = angleSlider.value;
  velocityValue.textContent = parseFloat(velocitySlider.value).toFixed(1);
  distanceValue.textContent = distanceSlider.value;
}

function displayStats(stats) {
  maxHeightEl.textContent = `${stats.maxHeight.toFixed(2)} m`;
  airtimeEl.textContent = `${stats.airtime.toFixed(2)} s`;
  rangeEl.textContent = `${stats.range.toFixed(2)} m`;
  passResultEl.textContent = stats.pass.text;
  passResultEl.className = stats.pass.className;
}

/** Map physics coordinates (meters) to canvas pixels. Origin at QB on ground. */
function toCanvas(xMeters, yMeters, plotWidth, plotHeight) {
  const scaleX = plotWidth / FIELD_MAX_METERS;
  const scaleY = plotHeight / 25; // ~25 m max height on screen
  return {
    cx: MARGIN_LEFT + xMeters * scaleX,
    cy: canvas.height - MARGIN_BOTTOM - yMeters * scaleY,
  };
}

/**
 * Draw football field: turf, end zone strip, yard lines every ~9.144 m (10 yards).
 */
function drawField(receiverDist) {
  const plotWidth = canvas.width - MARGIN_LEFT - MARGIN_RIGHT;
  const plotHeight = canvas.height - MARGIN_TOP - MARGIN_BOTTOM;
  const groundY = canvas.height - MARGIN_BOTTOM;

  // Sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, "#4a7ab0");
  skyGrad.addColorStop(1, "#87b8e8");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, canvas.width, groundY);

  // Turf
  const turfGrad = ctx.createLinearGradient(0, groundY, 0, canvas.height);
  turfGrad.addColorStop(0, "#2d6b3a");
  turfGrad.addColorStop(1, "#1e4d28");
  ctx.fillStyle = turfGrad;
  ctx.fillRect(MARGIN_LEFT, groundY, plotWidth, MARGIN_BOTTOM);

  // Yard lines: 1 yard ≈ 0.9144 m; draw every 10 yards (9.144 m)
  const YARD_METERS = 9.144;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.lineWidth = 2;
  ctx.font = "11px sans-serif";
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.textAlign = "center";

  for (let yards = 0; yards * YARD_METERS <= FIELD_MAX_METERS; yards += 10) {
    const xM = yards * YARD_METERS;
    const { cx } = toCanvas(xM, 0, plotWidth, plotHeight);
    if (cx > MARGIN_LEFT && cx < canvas.width - MARGIN_RIGHT) {
      ctx.beginPath();
      ctx.moveTo(cx, groundY);
      ctx.lineTo(cx, MARGIN_TOP + 20);
      ctx.stroke();
      if (yards > 0) {
        ctx.fillText(`${yards}`, cx, groundY + 18);
      }
    }
  }

  // Hash marks along sideline
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  for (let m = 4.572; m < FIELD_MAX_METERS; m += 4.572) {
    const { cx } = toCanvas(m, 0, plotWidth, plotHeight);
    ctx.beginPath();
    ctx.moveTo(cx, groundY);
    ctx.lineTo(cx, groundY - 8);
    ctx.stroke();
  }

  // Receiver marker
  const recv = toCanvas(receiverDist, 0, plotWidth, plotHeight);
  ctx.strokeStyle = "#ffd54f";
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(recv.cx, groundY);
  ctx.lineTo(recv.cx, MARGIN_TOP + 30);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#ffd54f";
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("Receiver", recv.cx + 6, MARGIN_TOP + 44);

  // QB at origin
  const qb = toCanvas(0, 0, plotWidth, plotHeight);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(qb.cx, qb.cy - 14, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a2f4a";
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("QB", qb.cx, qb.cy - 28);

  return { plotWidth, plotHeight, groundY };
}

/** Draw predicted trajectory path (dotted). */
function drawTrajectory(points, plotWidth, plotHeight) {
  if (points.length < 2) return;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  points.forEach((p, i) => {
    const { cx, cy } = toCanvas(p.x, p.y, plotWidth, plotHeight);
    if (i === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Draw football oriented along flight direction. */
function drawFootball(xM, yM, vx, vy, plotWidth, plotHeight) {
  const { cx, cy } = toCanvas(xM, yM, plotWidth, plotHeight);
  const angle = Math.atan2(-vy, vx); // canvas y increases downward

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Brown football body
  ctx.fillStyle = "#6b3a1f";
  ctx.strokeStyle = "#3d2212";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(0, 0, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // White laces
  ctx.strokeStyle = "#f5f0e6";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-5, 0);
  ctx.lineTo(5, 0);
  ctx.moveTo(-2, -2);
  ctx.lineTo(-2, 2);
  ctx.moveTo(1, -2);
  ctx.lineTo(1, 2);
  ctx.stroke();

  ctx.restore();
}

function buildTrajectorySamples(vx, vy, airtime, step = 0.05) {
  const points = [];
  for (let t = 0; t <= airtime; t += step) {
    const p = positionAtTime(t, vx, vy);
    if (p.y < 0) break;
    points.push(p);
  }
  const landing = positionAtTime(airtime, vx, vy);
  points.push({ x: landing.x, y: 0 });
  return points;
}

function renderFrame(receiverDist, ballX, ballY, vx, vy, showTrail) {
  const { plotWidth, plotHeight } = drawField(receiverDist);
  if (showTrail && trajectoryPoints.length) {
    drawTrajectory(trajectoryPoints, plotWidth, plotHeight);
  }
  if (ballX !== null && ballY !== null) {
    drawFootball(ballX, ballY, vx, vy, plotWidth, plotHeight);
  }
}

function setControlsEnabled(enabled) {
  angleSlider.disabled = !enabled;
  velocitySlider.disabled = !enabled;
  distanceSlider.disabled = !enabled;
  throwBtn.disabled = !enabled;
}

/**
 * Frame-by-frame animation using requestAnimationFrame.
 * Advances simTime each frame and updates ball position from kinematics.
 */
function animateThrow(stats, receiverDist) {
  const { vx, vy, airtime } = stats;
  const dt = 1 / 60; // ~60 FPS physics step (seconds per frame)
  let lastTimestamp = null;

  function frame(timestamp) {
    if (lastTimestamp === null) {
      lastTimestamp = timestamp;
    }
    const elapsed = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;

    simTime += elapsed > 0.05 ? dt : elapsed; // cap large tab gaps

    if (simTime >= airtime) {
      simTime = airtime;
      renderFrame(receiverDist, stats.range, 0, vx, vy, true);
      animating = false;
      setControlsEnabled(true);
      displayStats(stats);
      return;
    }

    const pos = positionAtTime(simTime, vx, vy);
    const y = Math.max(pos.y, 0);
    renderFrame(receiverDist, pos.x, y, vx, vy - GRAVITY * simTime, true);
    animationId = requestAnimationFrame(frame);
  }

  animationId = requestAnimationFrame(frame);
}

function startThrow() {
  if (animating) return;

  const angleDeg = parseFloat(angleSlider.value);
  const speed = parseFloat(velocitySlider.value);
  const receiverDist = parseFloat(distanceSlider.value);

  computedStats = computePhysicsStats(angleDeg, speed, receiverDist);
  const { vx, vy, airtime } = computedStats;

  trajectoryPoints = buildTrajectorySamples(vx, vy, airtime);
  simTime = 0;
  animating = true;
  setControlsEnabled(false);

  passResultEl.textContent = "In flight…";
  passResultEl.className = "result-pending";

  animateThrow(computedStats, receiverDist);
}

function resetSimulation() {
  if (animationId) {
    cancelAnimationFrame(animationId);
    animationId = null;
  }
  animating = false;
  simTime = 0;
  trajectoryPoints = [];
  setControlsEnabled(true);

  const receiverDist = parseFloat(distanceSlider.value);
  const stats = computePhysicsStats(
    parseFloat(angleSlider.value),
    parseFloat(velocitySlider.value),
    receiverDist
  );
  computedStats = stats;

  trajectoryPoints = buildTrajectorySamples(stats.vx, stats.vy, stats.airtime);
  renderFrame(receiverDist, null, null, stats.vx, stats.vy, true);
  displayStats(stats);
}

function onSliderInput() {
  updateSliderLabels();
  if (!animating) {
    resetSimulation();
  }
}

// Event listeners
angleSlider.addEventListener("input", onSliderInput);
velocitySlider.addEventListener("input", onSliderInput);
distanceSlider.addEventListener("input", onSliderInput);
throwBtn.addEventListener("click", startThrow);
resetBtn.addEventListener("click", resetSimulation);

// Initial render
updateSliderLabels();
resetSimulation();
