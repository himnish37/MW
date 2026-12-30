// State
let mode = "normal"; // "normal" | "custom"
let diceCount = 1;
let soundEnabled = true;
let isRolling = false;

// Presets for Custom Mode
const PRESETS = {
  yesno: ["✅ Yes", "❌ No", "🤔 Maybe", "🔄 Roll Again"],
  food: ["🍕 Pizza", "🌮 Tacos", "🍣 Sushi", "🍔 Burger", "🍝 Pasta", "🥗 Salad"],
  actions: ["🏃 Run", "🛡️ Defend", "⚔️ Attack", "✨ Heal", "🎲 Wildcard"],
  colors: ["🔴 Red", "🔵 Blue", "🟢 Green", "🟡 Yellow", "🟣 Purple", "🟠 Orange"]
};

// Grid positions (1-9) for classic 6-sided dice pips
const PIP_LAYOUTS = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9]
};

// DOM Elements
const modeControl = document.getElementById("modeControl");
const countControl = document.getElementById("countControl");
const customPanel = document.getElementById("customPanel");
const customInput = document.getElementById("customInput");
const customHint = document.getElementById("customHint");
const diceTray = document.getElementById("diceTray");
const diceStage = document.getElementById("diceStage");
const resultBanner = document.getElementById("resultBanner");
const rollBtn = document.getElementById("rollBtn");
const soundToggle = document.getElementById("soundToggle");
const historyList = document.getElementById("historyList");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");

// Web Audio API Synthesizer for Dice Clatter
let audioCtx = null;

function playDiceSound(type) {
  if (!soundEnabled) return;
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  if (type === "shake") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(160 + Math.random() * 140, now);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.start(now);
    osc.stop(now + 0.05);
  } else if (type === "land") {
    osc.type = "sine";
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.12);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.start(now);
    osc.stop(now + 0.12);
  }
}

// Parse custom options from textarea
function getCustomOptions() {
  const raw = customInput.value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return raw;
}

function updateCustomHint() {
  const opts = getCustomOptions();
  customHint.textContent =
    opts.length > 0
      ? `${opts.length} option${opts.length === 1 ? "" : "s"} loaded`
      : "Add at least 1 option to roll";
}

// Create a single die DOM element
function createDieElement(value, isCustom) {
  const die = document.createElement("div");
  die.className = isCustom ? "die custom-die" : "die";

  if (isCustom) {
    die.textContent = value;
  } else {
    const activePips = PIP_LAYOUTS[value] || PIP_LAYOUTS[1];
    for (let i = 1; i <= 9; i++) {
      const cell = document.createElement("div");
      if (activePips.includes(i)) {
        cell.className = "pip";
      }
      die.appendChild(cell);
    }
  }
  return die;
}

// Render initial idle dice
function renderIdleDice() {
  diceStage.innerHTML = "";
  const customOptions = getCustomOptions();

  for (let i = 0; i < diceCount; i++) {
    if (mode === "normal") {
      diceStage.appendChild(createDieElement((i % 6) + 1, false));
    } else {
      const label = customOptions[i % customOptions.length] || "?";
      diceStage.appendChild(createDieElement(label, true));
    }
  }
  resultBanner.textContent = "Press Roll or Spacebar";
}

// Roll Logic
function rollDice() {
  if (isRolling) return;

  const customOptions = getCustomOptions();
  if (mode === "custom" && customOptions.length === 0) {
    resultBanner.textContent = "Please enter at least one custom option!";
    customInput.focus();
    return;
  }

  isRolling = true;
  rollBtn.disabled = true;
  resultBanner.textContent = "Rolling...";

  // Add rolling animation to current dice
  diceStage.innerHTML = "";
  const dieElements = [];
  for (let i = 0; i < diceCount; i++) {
    const placeholder =
      mode === "normal"
        ? createDieElement(1, false)
        : createDieElement("...", true);
    placeholder.classList.add("rolling");
    diceStage.appendChild(placeholder);
    dieElements.push(placeholder);
  }

  // Play quick clatter sounds during roll
  const shakeInterval = setInterval(() => {
    playDiceSound("shake");
  }, 90);

  // Resolve roll after animation
  setTimeout(() => {
    clearInterval(shakeInterval);
    playDiceSound("land");

    diceStage.innerHTML = "";
    const results = [];

    for (let i = 0; i < diceCount; i++) {
      if (mode === "normal") {
        const val = Math.floor(Math.random() * 6) + 1;
        results.push(val);
        diceStage.appendChild(createDieElement(val, false));
      } else {
        const val = customOptions[Math.floor(Math.random() * customOptions.length)];
        results.push(val);
        diceStage.appendChild(createDieElement(val, true));
      }
    }

    // Update Banner & History
    if (mode === "normal") {
      const total = results.reduce((sum, n) => sum + n, 0);
      resultBanner.textContent =
        diceCount > 1
          ? `Rolled: ${results.join(", ")} — Total: ${total}`
          : `Rolled: ${total}`;
      addHistoryEntry(`[${results.join(", ")}]`, `Total: ${total}`);
    } else {
      resultBanner.textContent = `Result: ${results.join(" • ")}`;
      addHistoryEntry(results.join(" • "), "Custom");
    }

    isRolling = false;
    rollBtn.disabled = false;
  }, 520);
}

// Add entry to roll history
function addHistoryEntry(resultText, metaText) {
  const emptyMsg = historyList.querySelector(".empty-history");
  if (emptyMsg) emptyMsg.remove();

  const li = document.createElement("li");
  li.className = "history-item";

  const time = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });

  li.innerHTML = `
    <span><strong>${resultText}</strong> (${metaText})</span>
    <span class="history-time">${time}</span>
  `;

  historyList.prepend(li);

  // Keep last 20 rolls
  while (historyList.children.length > 20) {
    historyList.removeChild(historyList.lastChild);
  }
}

// Event Listeners
modeControl.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn || isRolling) return;

  modeControl.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  mode = btn.dataset.mode;

  customPanel.classList.toggle("hidden", mode !== "custom");
  renderIdleDice();
});

countControl.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn || isRolling) return;

  countControl.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  diceCount = Number(btn.dataset.count);

  renderIdleDice();
});

document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.preset;
    if (PRESETS[key]) {
      customInput.value = PRESETS[key].join("\n");
      updateCustomHint();
      renderIdleDice();
    }
  });
});

customInput.addEventListener("input", () => {
  updateCustomHint();
});

rollBtn.addEventListener("click", rollDice);
diceTray.addEventListener("click", rollDice);

soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundToggle.textContent = soundEnabled ? "🔊 Sound: On" : "🔇 Sound: Off";
});

clearHistoryBtn.addEventListener("click", () => {
  historyList.innerHTML = `<li class="empty-history">No rolls yet. Give it a spin!</li>`;
});

// Spacebar shortcut (ignored while typing in custom options)
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && document.activeElement !== customInput) {
    e.preventDefault();
    rollDice();
  }
});

// Initialize
updateCustomHint();
renderIdleDice();
