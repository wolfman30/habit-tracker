import { beforeEach, afterEach, describe, expect, test, vi } from "vitest";

const domTemplate = `
  <div id="flash" hidden></div>
  <form id="createHabitForm">
    <textarea name="notes"></textarea>
  </form>
  <button id="rolloverButton" type="button"></button>
  <button id="refreshButton" type="button"></button>
  <select id="timeZoneSelect"></select>
  <span id="rolloverSchedule"></span>
  <table>
    <tbody id="habitsTable"></tbody>
  </table>
  <section id="archivedPanel" hidden>
    <p id="archivedMeta"></p>
    <table>
      <tbody id="archivedHabitsTable"></tbody>
    </table>
  </section>
  <section id="editPanel" hidden>
    <div id="editMeta"></div>
    <p id="editEmptyState"></p>
    <form id="editHabitForm">
      <input type="text" name="name" />
      <select name="measurement">
        <option value="minutes">minutes</option>
        <option value="occurrences">occurrences</option>
      </select>
      <input type="number" name="target" />
      <textarea name="notes"></textarea>
    </form>
    <label id="editTargetLabel"></label>
    <p id="editTargetHint"></p>
  </section>
`;

async function importApp() {
  vi.resetModules();
  window.__HABIT_APP_DISABLE_AUTO_START__ = true;
  return import("../../public/app.js");
}

describe("habit dashboard UI", () => {
  beforeEach(() => {
    document.body.innerHTML = domTemplate;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete window.__HABIT_APP_DISABLE_AUTO_START__;
  });

  test("renderHabits shows empty state when no habits exist", async () => {
    const { renderHabits } = await importApp();
    renderHabits([]);

    const rows = document.querySelectorAll("#habitsTable tr");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("No habits yet");

    const editPanel = document.getElementById("editPanel");
    expect(editPanel?.hidden).toBe(true);

    const editForm = document.getElementById("editHabitForm");
    expect(editForm?.dataset.habitId).toBe("");
  });

  test("renderHabits populates list and syncs edit form", async () => {
    const { renderHabits } = await importApp();
    const habits = [
      {
        id: "habit-1",
        name: "Read",
        measurement: "minutes",
        targetUnitsPerDay: 30,
        completedUnitsToday: 18,
        progressTodayPercent: 0.6,
        status: "in-progress",
        currentStreakDays: 4,
        longestStreakDays: 5,
        lastGoalMetOn: "2024-05-30T12:00:00.000Z",
        updatedAt: "2024-05-30T12:00:00.000Z",
        notes: "Halfway there",
      },
    ];

    renderHabits(habits);

    const rows = document.querySelectorAll("#habitsTable tr");
    expect(rows).toHaveLength(1);
    expect(rows[0].classList.contains("selected")).toBe(true);
    expect(rows[0].querySelector(".habit-note")?.textContent).toContain("Halfway there");
    expect(rows[0].querySelector("progress")?.getAttribute("value")).toBe("60");

    const editPanel = document.getElementById("editPanel");
    expect(editPanel?.hidden).toBe(false);

    const editForm = document.getElementById("editHabitForm");
    expect(editForm?.hidden).toBe(false);
    expect(editForm?.dataset.habitId).toBe("habit-1");

    const nameInput = editForm?.querySelector('input[name="name"]');
    expect(nameInput?.value).toBe("Read");

    const notesInput = editForm?.querySelector('textarea[name="notes"]');
    expect(notesInput?.value).toBe("Halfway there");
  });

  test("selectHabit updates selection and edit metadata", async () => {
    const { renderHabits, selectHabit } = await importApp();
    renderHabits([
      {
        id: "one",
        name: "Meditate",
        measurement: "occurrences",
        targetUnitsPerDay: 3,
        completedUnitsToday: 1,
        progressTodayPercent: 0.33,
        status: "in-progress",
        currentStreakDays: 2,
        longestStreakDays: 3,
        lastGoalMetOn: null,
        updatedAt: "2024-05-30T12:00:00.000Z",
        notes: "Morning focus",
      },
      {
        id: "two",
        name: "Stretch",
        measurement: "minutes",
        targetUnitsPerDay: 15,
        completedUnitsToday: 15,
        progressTodayPercent: 1,
        status: "done",
        currentStreakDays: 5,
        longestStreakDays: 6,
        lastGoalMetOn: "2024-05-30T12:00:00.000Z",
        updatedAt: "2024-05-30T12:00:00.000Z",
        notes: "Goal met",
      },
    ]);

    selectHabit("two");

    const selectedRow = document.querySelector('#habitsTable tr[data-habit-id="two"]');
    expect(selectedRow?.classList.contains("selected")).toBe(true);

    const editMeta = document.getElementById("editMeta");
    expect(editMeta?.textContent).toContain("Stretch");

    const targetHint = document.getElementById("editTargetHint");
    expect(targetHint?.textContent).toContain("Currently 15/15");
  });

  test("setEditTargetUI adjusts labels for measurement type", async () => {
    const { setEditTargetUI } = await importApp();
    const hint = document.getElementById("editTargetHint");
    const label = document.getElementById("editTargetLabel");
    const targetInput = document.querySelector('#editHabitForm input[name="target"]');

    setEditTargetUI("occurrences", {
      progressHabit: {
        measurement: "occurrences",
        completedUnitsToday: 2,
        targetUnitsPerDay: 4,
      },
    });

    expect(label?.textContent).toContain("occurrences");
    expect(hint?.textContent).toContain("Currently 2/4");
    expect(targetInput?.getAttribute("placeholder")).toMatch(/e\.g\./);
  });
});
