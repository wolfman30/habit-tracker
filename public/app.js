const flashEl = document.getElementById("flash");
const habitsTable = document.getElementById("habitsTable");
const createForm = document.getElementById("createHabitForm");
const rolloverButton = document.getElementById("rolloverButton");
const refreshButton = document.getElementById("refreshButton");
const timeZoneSelect = document.getElementById("timeZoneSelect");
const rolloverSchedule = document.getElementById("rolloverSchedule");
const editPanel = document.getElementById("editPanel");
const editForm = document.getElementById("editHabitForm");
const editMeta = document.getElementById("editMeta");
const editEmptyState = document.getElementById("editEmptyState");
const editTargetLabel = document.getElementById("editTargetLabel");
const editTargetHint = document.getElementById("editTargetHint");
const archivedPanel = document.getElementById("archivedPanel");
const archivedMeta = document.getElementById("archivedMeta");
const archivedTable = document.getElementById("archivedHabitsTable");

const editNameInput = editForm?.querySelector('input[name="name"]') ?? null;
const editMeasurementSelect = editForm?.querySelector('select[name="measurement"]') ?? null;
const editTargetInput = editForm?.querySelector('input[name="target"]') ?? null;
const editNotesInput = editForm?.querySelector('textarea[name="notes"]') ?? null;
const createNotesInput = createForm?.querySelector('textarea[name="notes"]') ?? null;

const measurementCopy = {
  minutes: {
    targetLabel: "Daily target (minutes)",
    hint: "How many minutes you plan to invest each day.",
    placeholder: "e.g. 30",
    unitsLabel: "minutes",
  },
  occurrences: {
    targetLabel: "Daily target (occurrences)",
    hint: "How many times you aim to complete it per day.",
    placeholder: "e.g. 3",
    unitsLabel: "occurrences",
  },
};

const TIMEZONE_STORAGE_KEY = "habitTracker.timeZone";

let currentHabits = [];
let selectedHabitId = null;
let selectedTimeZone = loadPreferredTimeZone();
let autoRolloverTimerId = null;
let rolloverScheduleIntervalId = null;
let nextAutoRolloverAt = null;
let rolloverInFlight = false;
let eventHandlersRegistered = false;
let autoRefreshIntervalId = null;

function selectHabit(habitId, { focusProgress = false } = {}) {
  selectedHabitId = habitId ?? null;
  const rows = habitsTable.querySelectorAll("tr[data-habit-id]");
  rows.forEach((row) => {
    const isSelected = row.dataset.habitId === selectedHabitId;
    row.classList.toggle("selected", Boolean(isSelected));
    if (isSelected && focusProgress) {
      const input = row.querySelector('.progress-form input[name="amount"]');
      if (input && !input.disabled) {
        input.focus();
        input.select();
      }
    }
  });

  syncEditForm();
}

function loadPreferredTimeZone() {
  try {
    const stored = window.localStorage?.getItem(TIMEZONE_STORAGE_KEY);
    if (stored) {
      return stored;
    }
  } catch (_) {
    // ignore storage failures
  }

  return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
}

function storePreferredTimeZone(value) {
  try {
    window.localStorage?.setItem(TIMEZONE_STORAGE_KEY, value);
  } catch (_) {
    // ignore storage failures
  }
}

function getSupportedTimeZones() {
  if (typeof Intl.supportedValuesOf === "function") {
    return Intl.supportedValuesOf("timeZone");
  }

  return [
    "UTC",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "Europe/London",
    "Europe/Paris",
    "Asia/Tokyo",
    "Asia/Singapore",
    "Australia/Sydney",
  ];
}

function formatTimeZoneOption(timeZone) {
  try {
    const formatter = new Intl.DateTimeFormat([], {
      timeZone,
      timeZoneName: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const timeZoneName = formatter
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    return timeZoneName ? `${timeZone} (${timeZoneName})` : timeZone;
  } catch (_) {
    return timeZone;
  }
}

function populateTimeZoneSelect() {
  if (!(timeZoneSelect instanceof HTMLSelectElement)) {
    return;
  }

  const zones = getSupportedTimeZones();
  const fragment = document.createDocumentFragment();

  zones.forEach((zone) => {
    const option = document.createElement("option");
    option.value = zone;
    option.textContent = formatTimeZoneOption(zone);
    fragment.appendChild(option);
  });

  timeZoneSelect.innerHTML = "";
  timeZoneSelect.appendChild(fragment);

  if (selectedTimeZone && !zones.includes(selectedTimeZone)) {
    const customOption = document.createElement("option");
    customOption.value = selectedTimeZone;
    customOption.textContent = selectedTimeZone;
    timeZoneSelect.appendChild(customOption);
  }

  if (selectedTimeZone) {
    timeZoneSelect.value = selectedTimeZone;
  }
}

function getTimeZoneSnapshot(date, timeZone) {
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    const parts = dtf.formatToParts(date);
    const values = {};
    for (const part of parts) {
      if (part.type !== "literal") {
        values[part.type] = Number(part.value);
      }
    }

    if (!values.year) {
      return null;
    }

    const asUTC = Date.UTC(
      values.year,
      values.month - 1,
      values.day,
      values.hour,
      values.minute,
      values.second,
    );
    const offset = asUTC - date.getTime();

    return { ...values, offset };
  } catch (_) {
    return null;
  }
}

function computeNextMidnight(timeZone) {
  const snapshot = getTimeZoneSnapshot(new Date(), timeZone);
  if (!snapshot) {
    return null;
  }

  const baseUTC = Date.UTC(snapshot.year, snapshot.month - 1, snapshot.day + 1, 0, 0, 0);
  let candidate = baseUTC - snapshot.offset;

  for (let index = 0; index < 3; index += 1) {
    const adjustmentSnapshot = getTimeZoneSnapshot(new Date(candidate), timeZone);
    if (!adjustmentSnapshot) {
      break;
    }
    const adjusted = baseUTC - adjustmentSnapshot.offset;
    if (Math.abs(adjusted - candidate) < 500) {
      candidate = adjusted;
      break;
    }
    candidate = adjusted;
  }

  return new Date(candidate);
}

function formatRelativeDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "soon";
  }

  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours <= 0) {
    return minutes <= 1 ? "in under a minute" : `in ${minutes} min`;
  }

  const minutePart = minutes === 0 ? "" : ` ${minutes} min`;
  return `in ${hours} h${minutePart}`;
}

function updateRolloverSchedule(nextDate) {
  if (!(rolloverSchedule instanceof HTMLElement)) {
    return;
  }

  if (!selectedTimeZone) {
    rolloverSchedule.textContent = "Auto rollover unavailable.";
    return;
  }

  if (!(nextDate instanceof Date) || Number.isNaN(nextDate.getTime())) {
    rolloverSchedule.textContent = `Auto rollover unavailable for ${selectedTimeZone}.`;
    return;
  }

  const timeFormatter = new Intl.DateTimeFormat([], {
    timeZone: selectedTimeZone,
    hour: "numeric",
    minute: "2-digit",
  });

  const formattedTime = timeFormatter.format(nextDate);
  const relative = formatRelativeDuration(nextDate.getTime() - Date.now());

  rolloverSchedule.textContent = `Auto rollover at ${formattedTime} (${selectedTimeZone}) ${relative}.`;
}

async function performRollover({ auto = false } = {}) {
  if (rolloverInFlight) {
    return;
  }

  rolloverInFlight = true;
  nextAutoRolloverAt = null;

  try {
    await apiRequest("/habits/rollover", { method: "POST" });
    showFlash(auto ? "Started a fresh day automatically." : "Rolled over to a fresh day.");
    await refreshDashboard();
  } catch (error) {
    showFlash(error instanceof Error ? error.message : "Rollover failed", "error");
  } finally {
    rolloverInFlight = false;
    scheduleAutoRollover();
  }
}

function scheduleAutoRollover() {
  if (autoRolloverTimerId !== null) {
    window.clearTimeout(autoRolloverTimerId);
    autoRolloverTimerId = null;
  }

  if (rolloverScheduleIntervalId !== null) {
    window.clearInterval(rolloverScheduleIntervalId);
    rolloverScheduleIntervalId = null;
  }

  if (!selectedTimeZone) {
    nextAutoRolloverAt = null;
    updateRolloverSchedule(null);
    return;
  }

  const nextMidnight = computeNextMidnight(selectedTimeZone);
  if (!nextMidnight) {
    nextAutoRolloverAt = null;
    updateRolloverSchedule(null);
    return;
  }

  const delay = nextMidnight.getTime() - Date.now();
  nextAutoRolloverAt = nextMidnight.getTime();
  updateRolloverSchedule(nextMidnight);

  rolloverScheduleIntervalId = window.setInterval(() => {
    if (nextAutoRolloverAt) {
      updateRolloverSchedule(new Date(nextAutoRolloverAt));
    }
  }, 60000);

  if (delay <= 0) {
    autoRolloverTimerId = window.setTimeout(() => {
      autoRolloverTimerId = null;
      performRollover({ auto: true });
    }, 2500);
    return;
  }

  autoRolloverTimerId = window.setTimeout(() => {
    autoRolloverTimerId = null;
    performRollover({ auto: true });
  }, delay);
}

function initializeTimeZoneControls() {
  if (!(timeZoneSelect instanceof HTMLSelectElement)) {
    selectedTimeZone = "";
    updateRolloverSchedule(null);
    return;
  }

  populateTimeZoneSelect();

  timeZoneSelect.addEventListener("change", () => {
    selectedTimeZone = timeZoneSelect.value || "";
    if (selectedTimeZone) {
      storePreferredTimeZone(selectedTimeZone);
    }
    scheduleAutoRollover();
  });

  scheduleAutoRollover();
}

function maybeCatchMissedRollover() {
  if (!nextAutoRolloverAt || rolloverInFlight) {
    return;
  }

  if (Date.now() >= nextAutoRolloverAt) {
    performRollover({ auto: true });
  }
}

function getHabitById(id) {
  return currentHabits.find((habit) => habit.id === id);
}

function setEditTargetUI(measurement, options = {}) {
  if (!(editTargetLabel instanceof HTMLElement)) {
    return;
  }

  const copy = measurementCopy[measurement] ?? measurementCopy.minutes;

  editTargetLabel.textContent = copy.targetLabel;

  if (editTargetHint instanceof HTMLElement) {
    const { progressHabit } = options;
    if (progressHabit && progressHabit.measurement === measurement) {
      editTargetHint.textContent = `${copy.hint} Currently ${progressHabit.completedUnitsToday}/${progressHabit.targetUnitsPerDay} ${copy.unitsLabel} logged today.`;
    } else {
      editTargetHint.textContent = copy.hint;
    }
  }

  if (editTargetInput instanceof HTMLInputElement) {
    editTargetInput.placeholder = copy.placeholder;
    editTargetInput.step = "1";
    editTargetInput.min = "1";
  }
}

function syncEditForm() {
  if (!(editForm instanceof HTMLFormElement) || !(editMeta instanceof HTMLElement) || !(editEmptyState instanceof HTMLElement)) {
    return;
  }

  const habit = selectedHabitId ? getHabitById(selectedHabitId) : undefined;
  if (editPanel instanceof HTMLElement) {
    editPanel.hidden = !habit;
  }

  if (!habit) {
    editForm.hidden = true;
    editForm.dataset.habitId = "";
    editEmptyState.hidden = true;
    editMeta.textContent = "No habit selected";
    if (editNameInput instanceof HTMLInputElement) {
      editNameInput.value = "";
      editNameInput.classList.remove("invalid");
      editNameInput.setCustomValidity("");
    }
    if (editMeasurementSelect instanceof HTMLSelectElement) {
      editMeasurementSelect.value = "minutes";
      editMeasurementSelect.classList.remove("invalid");
      editMeasurementSelect.setCustomValidity("");
    }
    if (editTargetInput instanceof HTMLInputElement) {
      editTargetInput.value = "";
      editTargetInput.classList.remove("invalid");
      editTargetInput.setCustomValidity("");
    }
    if (editNotesInput instanceof HTMLTextAreaElement) {
      editNotesInput.value = "";
      editNotesInput.classList.remove("invalid");
      editNotesInput.setCustomValidity("");
    }
    setEditTargetUI("minutes");
    return;
  }

  editForm.hidden = false;
  editEmptyState.hidden = true;
  editForm.dataset.habitId = habit.id;
  editMeta.textContent = `Editing “${habit.name}”`;

  if (editNameInput instanceof HTMLInputElement) {
    editNameInput.value = habit.name;
    editNameInput.classList.remove("invalid");
    editNameInput.setCustomValidity("");
  }

  if (editMeasurementSelect instanceof HTMLSelectElement) {
    editMeasurementSelect.value = habit.measurement;
    editMeasurementSelect.classList.remove("invalid");
    editMeasurementSelect.setCustomValidity("");
  }

  if (editTargetInput instanceof HTMLInputElement) {
    editTargetInput.value = habit.targetUnitsPerDay.toString();
    editTargetInput.classList.remove("invalid");
    editTargetInput.setCustomValidity("");
  }

  if (editNotesInput instanceof HTMLTextAreaElement) {
    editNotesInput.value = habit.notes ?? "";
    editNotesInput.classList.remove("invalid");
    editNotesInput.setCustomValidity("");
  }

  setEditTargetUI(habit.measurement, { progressHabit: habit });
}

function showFlash(message, variant = "info") {
  flashEl.textContent = message;
  flashEl.dataset.variant = variant;
  flashEl.hidden = false;
  window.clearTimeout(showFlash.timer);
  showFlash.timer = window.setTimeout(() => {
    flashEl.hidden = true;
  }, 3500);
}

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
    ...options,
  });

  if (!response.ok) {
    let errorMessage = `${response.status} ${response.statusText}`;
    try {
      const payload = await response.json();
      if (payload?.error) {
        errorMessage = payload.error;
      }
    } catch (_) {
      // ignore JSON parse issues
    }
    throw new Error(errorMessage);
  }

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    return response.json();
  }

  return response.text();
}

function formatPercent(value) {
  return `${Math.round(value * 100)}%`;
}

function formatDate(iso) {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function renderMetrics(metrics) {
  document.getElementById("totalHabits").textContent = metrics.totals.totalHabits;
  document.getElementById("goalsMet").textContent = metrics.totals.goalsMetToday;
  document.getElementById("avgCompletion").textContent = formatPercent(
    metrics.progress.averageCompletionPercent,
  );

  const top = metrics.streaks.longestCurrent || metrics.streaks.longestEver;
  document.getElementById("topStreak").textContent = top ? `${top.habitName} · ${top.days} day streak` : "—";
}

function renderHabits(habits) {
  currentHabits = Array.isArray(habits) ? habits : [];
  habitsTable.innerHTML = "";

  if (!currentHabits.length) {
    selectedHabitId = null;
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = "No habits yet. Use the form above to create one.";
    row.appendChild(cell);
    habitsTable.appendChild(row);
    syncEditForm();
    return;
  }

  if (selectedHabitId && !currentHabits.some((habit) => habit.id === selectedHabitId)) {
    selectedHabitId = null;
  }

  if (!selectedHabitId) {
    selectedHabitId = currentHabits[0].id;
  }

  currentHabits.forEach((habit) => {
    const row = document.createElement("tr");
    row.dataset.habitId = habit.id;
    row.tabIndex = 0;

    const nameCell = document.createElement("td");
    const nameStrong = document.createElement("strong");
    nameStrong.textContent = habit.name;
    nameCell.appendChild(nameStrong);

    nameCell.appendChild(document.createElement("br"));
    const measurementSmall = document.createElement("small");
    measurementSmall.textContent = habit.measurement;
    nameCell.appendChild(measurementSmall);

    if (habit.notes) {
      const notesParagraph = document.createElement("p");
      notesParagraph.className = "habit-note";
      notesParagraph.textContent = habit.notes;
      nameCell.appendChild(notesParagraph);
    }
    nameCell.dataset.label = "Name";
    row.appendChild(nameCell);

    const progressCell = document.createElement("td");
    const percent = Math.round(Math.min(1, habit.progressTodayPercent) * 100);
    progressCell.innerHTML = `
      <div class="progress-bar">
        <progress value="${percent}" max="100"></progress>
        <span>${percent}%</span>
      </div>
      <small>${habit.completedUnitsToday}/${habit.targetUnitsPerDay} today</small>
    `;
    progressCell.dataset.label = "Progress";
    row.appendChild(progressCell);

    const streakCell = document.createElement("td");
    streakCell.innerHTML = `
      <div class="streak-pill">🔥 ${habit.currentStreakDays} day streak</div>
      <small>Peak: ${habit.longestStreakDays} days</small>
    `;
    streakCell.dataset.label = "Streak";
    row.appendChild(streakCell);

    const lastMetCell = document.createElement("td");
    lastMetCell.textContent = formatDate(habit.lastGoalMetOn);
    lastMetCell.dataset.label = "Last goal met";
    row.appendChild(lastMetCell);

    const remainingToday = Math.max(0, habit.targetUnitsPerDay - habit.completedUnitsToday);
    const disableProgress = remainingToday <= 0;
    const placeholder = disableProgress ? "Goal met" : "Add units";
    const hintCopy = disableProgress ? "Goal met today 🎉" : `${remainingToday} remaining today`;
    const valueAttr = disableProgress ? "" : ` value="${remainingToday}"`;
    const maxAttr = disableProgress ? "" : ` max="${remainingToday}"`;
    const disabledAttr = disableProgress ? " disabled" : "";

    const actionsCell = document.createElement("td");
    actionsCell.className = "actions";
    actionsCell.innerHTML = `
      <div class="action-stack" data-habit-id="${habit.id}">
        <form class="progress-form" data-habit-id="${habit.id}" data-remaining="${remainingToday}">
          <div class="input-group">
            <input type="number" name="amount" min="1" step="1" placeholder="${placeholder}"${valueAttr}${maxAttr}${disabledAttr} required />
            <small class="input-hint">${hintCopy}</small>
          </div>
          <button type="submit" class="btn small primary"${disabledAttr}>Log</button>
        </form>
        <div class="button-row">
          <button type="button" class="btn small ghost reset-button" data-habit-id="${habit.id}">
            Reset
          </button>
        </div>
        <div class="delete-row">
          <button type="button" class="btn small danger delete-button" data-habit-id="${habit.id}">
            Delete
          </button>
        </div>
      </div>
    `;
    actionsCell.dataset.label = "Actions";
    row.appendChild(actionsCell);

    habitsTable.appendChild(row);
  });

  selectHabit(selectedHabitId);
}

function renderArchivedHabits(habits) {
  if (!archivedTable || !archivedPanel) {
    return;
  }

  const archived = Array.isArray(habits) ? habits : [];
  archivedTable.innerHTML = "";

  if (archived.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.textContent = "No archived habits yet.";
    row.appendChild(cell);
    archivedTable.appendChild(row);
    if (archivedPanel instanceof HTMLElement) {
      archivedPanel.hidden = false;
    }
    if (archivedMeta instanceof HTMLElement) {
      archivedMeta.textContent = "No archived habits yet";
    }
    return;
  }

  if (archivedPanel instanceof HTMLElement) {
    archivedPanel.hidden = false;
  }

  if (archivedMeta instanceof HTMLElement) {
    archivedMeta.textContent = `${archived.length} archived ${archived.length === 1 ? "habit" : "habits"}`;
  }

  archived.forEach((habit) => {
    const row = document.createElement("tr");

    const nameCell = document.createElement("td");
    const nameStrong = document.createElement("strong");
    nameStrong.textContent = habit.name;
    nameCell.appendChild(nameStrong);

    const measurementDetail = document.createElement("small");
    measurementDetail.textContent = habit.measurement;
    nameCell.appendChild(document.createElement("br"));
    nameCell.appendChild(measurementDetail);

    if (habit.notes) {
      const noteParagraph = document.createElement("p");
      noteParagraph.className = "habit-note";
      noteParagraph.textContent = habit.notes;
      nameCell.appendChild(noteParagraph);
    }
    row.appendChild(nameCell);

    const lastGoalCell = document.createElement("td");
    lastGoalCell.textContent = formatDate(habit.lastGoalMetOn);
    row.appendChild(lastGoalCell);

    const archivedCell = document.createElement("td");
    archivedCell.textContent = formatDate(habit.archivedAt ?? null);
    row.appendChild(archivedCell);

    const notesCell = document.createElement("td");
    notesCell.textContent = habit.notes || "—";
    row.appendChild(notesCell);

    archivedTable.appendChild(row);
  });
}

async function refreshDashboard() {
  try {
    const [stats, metrics, archived] = await Promise.all([
      apiRequest("/stats"),
      apiRequest("/metrics"),
      apiRequest("/habits/archive"),
    ]);
    renderHabits(stats.habits ?? []);
    renderMetrics(metrics.metrics ?? {
      totals: { totalHabits: 0, goalsMetToday: 0 },
      progress: { averageCompletionPercent: 0 },
      streaks: { longestCurrent: null, longestEver: null },
    });
    renderArchivedHabits(archived.habits ?? []);
  } catch (error) {
    showFlash(error.message ?? "Failed to load dashboard", "error");
    console.error(error);
  }
}

function registerEventHandlers() {
  if (eventHandlersRegistered) {
    return;
  }
  eventHandlersRegistered = true;

  if (createForm instanceof HTMLFormElement) {
    createForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(createForm);
      const payload = {
        name: formData.get("name")?.toString().trim(),
        measurement: formData.get("measurement")?.toString() ?? "minutes",
        targetUnitsPerDay: Number(formData.get("target")),
      };

      const notesValue = formData.get("notes");
      const notes = typeof notesValue === "string" ? notesValue.trim() : "";
      if (notes) {
        payload.notes = notes;
      }

      if (!payload.name) {
        showFlash("Please provide a name.", "error");
        return;
      }

      createForm.querySelectorAll("input, select, textarea, button").forEach((el) => {
        el.disabled = true;
      });

      try {
        const result = await apiRequest("/habits", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (result?.habit?.id) {
          selectedHabitId = result.habit.id;
        }
        createForm.reset();
        showFlash(`Created habit “${payload.name}”.`);
        await refreshDashboard();
      } catch (error) {
        showFlash(error.message ?? "Failed to create habit", "error");
      } finally {
        createForm.querySelectorAll("input, select, textarea, button").forEach((el) => {
          el.disabled = false;
        });
      }
    });
  }

  if (rolloverButton instanceof HTMLButtonElement) {
    rolloverButton.addEventListener("click", async () => {
      rolloverButton.disabled = true;
      try {
        await performRollover({ auto: false });
      } finally {
        rolloverButton.disabled = false;
      }
    });
  }

  if (refreshButton instanceof HTMLButtonElement) {
    refreshButton.addEventListener("click", () => {
      refreshDashboard();
    });
  }

  if (editMeasurementSelect instanceof HTMLSelectElement) {
    editMeasurementSelect.addEventListener("change", () => {
      const measurement = editMeasurementSelect.value === "occurrences" ? "occurrences" : "minutes";
      const habit = selectedHabitId ? getHabitById(selectedHabitId) : undefined;
      setEditTargetUI(measurement, { progressHabit: habit });
    });
  }

  if (editForm instanceof HTMLFormElement) {
    editForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const { habitId } = editForm.dataset;
      if (!habitId) {
        showFlash("Select a habit to edit first.", "error");
        return;
      }

      const habit = getHabitById(habitId);
      if (!habit) {
        showFlash("Habit not found. Refresh the dashboard and try again.", "error");
        return;
      }

      if (editNameInput instanceof HTMLInputElement) {
        editNameInput.setCustomValidity("");
        editNameInput.classList.remove("invalid");
      }
      if (editTargetInput instanceof HTMLInputElement) {
        editTargetInput.setCustomValidity("");
        editTargetInput.classList.remove("invalid");
      }
      if (editNotesInput instanceof HTMLTextAreaElement) {
        editNotesInput.setCustomValidity("");
        editNotesInput.classList.remove("invalid");
      }

      if (!editForm.reportValidity()) {
        return;
      }

      const formData = new FormData(editForm);
      const rawName = formData.get("name");
      const rawMeasurement = formData.get("measurement");
      const rawTarget = formData.get("target");
  const rawNotes = formData.get("notes");

      const name = typeof rawName === "string" ? rawName.trim() : "";
      if (!name) {
        if (editNameInput instanceof HTMLInputElement) {
          editNameInput.classList.add("invalid");
          editNameInput.setCustomValidity("Please provide a name.");
          editNameInput.reportValidity();
        }
        return;
      }

      const measurement = rawMeasurement === "occurrences" ? "occurrences" : "minutes";

      const target = Number(rawTarget);
      if (!Number.isFinite(target) || target <= 0) {
        if (editTargetInput instanceof HTMLInputElement) {
          editTargetInput.classList.add("invalid");
          editTargetInput.setCustomValidity("Target must be a positive number.");
          editTargetInput.reportValidity();
        }
        return;
      }

      const truncatedTarget = Math.trunc(target);

      if (editTargetInput instanceof HTMLInputElement) {
        editTargetInput.value = truncatedTarget.toString();
      }

      const updates = {};

      if (name !== habit.name) {
        updates.name = name;
      }

      if (measurement !== habit.measurement) {
        updates.measurement = measurement;
      }

      if (truncatedTarget !== habit.targetUnitsPerDay) {
        updates.targetUnitsPerDay = truncatedTarget;
      } else if (measurement !== habit.measurement) {
        updates.targetUnitsPerDay = truncatedTarget;
      }

      const notes = typeof rawNotes === "string" ? rawNotes.trim() : "";
      if (notes !== (habit.notes ?? "")) {
        updates.notes = notes;
      }

      if (Object.keys(updates).length === 0) {
        showFlash("No changes to save.", "info");
        return;
      }

      const controls = editForm.querySelectorAll("input, select, textarea, button");
      controls.forEach((el) => {
        el.disabled = true;
      });

      try {
        await apiRequest(`/habits/${habit.id}`, {
          method: "PATCH",
          body: JSON.stringify(updates),
        });
        selectedHabitId = habit.id;
        showFlash("Habit details updated.");
        await refreshDashboard();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to update habit";
        showFlash(message, "error");
      } finally {
        controls.forEach((el) => {
          el.disabled = false;
        });
        syncEditForm();
      }
    });

    editForm.addEventListener("reset", (event) => {
      event.preventDefault();
      syncEditForm();
    });

    editForm.addEventListener("input", (event) => {
      const { target } = event;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement
      ) {
        target.classList.remove("invalid");
        target.setCustomValidity("");
      }
    });
  }

  if (habitsTable instanceof HTMLElement) {
    habitsTable.addEventListener("click", (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const row = target ? target.closest("tr[data-habit-id]") : null;
      if (!(row instanceof HTMLTableRowElement)) {
        return;
      }
      if (!habitsTable.contains(row)) {
        return;
      }

      const { habitId } = row.dataset;
      if (!habitId) {
        return;
      }

      const interactive = target ? target.closest("button, input, select, form") : null;
      selectHabit(habitId, { focusProgress: !interactive });
    });
  }

  document.addEventListener("focusin", (event) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const row = target ? target.closest("tr[data-habit-id]") : null;
    if (!(row instanceof HTMLTableRowElement)) {
      return;
    }
    if (!(habitsTable instanceof HTMLElement) || !habitsTable.contains(row)) {
      return;
    }
    const { habitId } = row.dataset;
    if (!habitId) {
      return;
    }
    selectHabit(habitId);
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) {
      return;
    }

    if (form.matches(".progress-form")) {
      event.preventDefault();
      const { habitId } = form.dataset;
      if (!habitId) {
        return;
      }
      const amountInput = form.amount;
      const hint = form.querySelector(".input-hint");
      const habit = currentHabits.find((item) => item.id === habitId);
      const remaining = habit ? Math.max(0, habit.targetUnitsPerDay - habit.completedUnitsToday) : null;
      const amount = Number(amountInput?.value);

      if (amountInput) {
        amountInput.setCustomValidity("");
        amountInput.classList.remove("invalid");
      }
      if (hint) {
        hint.classList.remove("error");
        if (typeof remaining === "number") {
          hint.textContent = remaining > 0 ? `${remaining} remaining today` : "Goal met today 🎉";
        }
      }

      if (habit && remaining !== null && remaining <= 0) {
        showFlash("You already nailed this habit today. Roll it over or come back tomorrow!", "info");
        return;
      }

      if (!Number.isFinite(amount) || amount <= 0) {
        if (amountInput) {
          amountInput.classList.add("invalid");
          amountInput.setCustomValidity("Enter a positive number.");
          amountInput.reportValidity();
        }
        return;
      }

      if (habit && remaining !== null && amount > remaining) {
        if (amountInput) {
          amountInput.classList.add("invalid");
          amountInput.setCustomValidity(`Only ${remaining} remaining today.`);
          amountInput.reportValidity();
        }
        if (hint) {
          hint.textContent = `Only ${remaining} remaining today`;
          hint.classList.add("error");
        }
        return;
      }

      selectHabit(habitId);

      form.querySelectorAll("input, button").forEach((el) => {
        el.disabled = true;
      });

      try {
        await apiRequest(`/habits/${habitId}/progress`, {
          method: "POST",
          body: JSON.stringify({ amount }),
        });
        showFlash("Progress logged.");
        await refreshDashboard();
      } catch (error) {
        showFlash(error.message ?? "Failed to log progress", "error");
      } finally {
        form.reset();
        form.querySelectorAll("input, button").forEach((el) => {
          el.disabled = false;
        });
        if (amountInput) {
          amountInput.classList.remove("invalid");
          amountInput.setCustomValidity("");
        }
      }
    }
  });

  document.addEventListener("input", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    if (!input.matches('.progress-form input[name="amount"]')) {
      return;
    }
    const form = input.closest(".progress-form");
    if (!(form instanceof HTMLFormElement)) {
      return;
    }
    const hint = form.querySelector(".input-hint");
    input.classList.remove("invalid");
    input.setCustomValidity("");
    if (hint) {
      const { habitId } = form.dataset;
      const habit = currentHabits.find((item) => item.id === habitId);
      const remaining = habit ? Math.max(0, habit.targetUnitsPerDay - habit.completedUnitsToday) : null;
      hint.classList.remove("error");
      if (typeof remaining === "number") {
        hint.textContent = remaining > 0 ? `${remaining} remaining today` : "Goal met today 🎉";
      }
    }
  });

  document.addEventListener("click", async (event) => {
    const button = event.target;
    if (!(button instanceof HTMLButtonElement)) {
      return;
    }

    if (button.matches(".reset-button")) {
      const { habitId } = button.dataset;
      if (!habitId) {
        return;
      }

      selectHabit(habitId);

      button.disabled = true;
      try {
        await apiRequest(`/habits/${habitId}/reset`, { method: "POST" });
        showFlash("Progress reset.");
        await refreshDashboard();
      } catch (error) {
        showFlash(error.message ?? "Failed to reset habit", "error");
      } finally {
        button.disabled = false;
      }
      return;
    }

    if (button.matches(".delete-button")) {
      const { habitId } = button.dataset;
      if (!habitId) {
        return;
      }

      const habit = getHabitById(habitId);
      const habitName = habit?.name ?? "this habit";
      const confirmed = window.confirm(
        `Archive "${habitName}"? You can still find it under Previous habits.`,
      );
      if (!confirmed) {
        return;
      }

      button.disabled = true;
      try {
        await apiRequest(`/habits/${habitId}`, { method: "DELETE" });
        if (selectedHabitId === habitId) {
          selectedHabitId = null;
        }
        showFlash(`Archived “${habitName}”.`, "info");
        await refreshDashboard();
      } catch (error) {
        showFlash(error.message ?? "Failed to delete habit", "error");
      } finally {
        button.disabled = false;
      }
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      maybeCatchMissedRollover();
      scheduleAutoRollover();
    }
  });

  window.addEventListener("focus", () => {
    maybeCatchMissedRollover();
    scheduleAutoRollover();
  });
}

function initializeApp() {
  if (typeof window === "undefined") {
    return;
  }

  registerEventHandlers();
  initializeTimeZoneControls();
  maybeCatchMissedRollover();
  scheduleAutoRollover();
  refreshDashboard();

  if (autoRefreshIntervalId !== null) {
    window.clearInterval(autoRefreshIntervalId);
  }
  autoRefreshIntervalId = window.setInterval(refreshDashboard, 15000);
}

if (typeof window !== "undefined" && !window.__HABIT_APP_DISABLE_AUTO_START__) {
  initializeApp();
}

export {
  renderHabits,
  selectHabit,
  syncEditForm,
  initializeApp,
  setEditTargetUI,
  getSupportedTimeZones,
  formatTimeZoneOption,
  computeNextMidnight,
  formatRelativeDuration,
};
