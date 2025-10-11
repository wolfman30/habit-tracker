import "@testing-library/jest-dom/vitest";
import { describe, expect, test, vi } from "vitest";

function buildDomSkeleton() {
  document.body.innerHTML = `
    <main>
      <output id="flash"></output>
      <section id="editPanel" hidden>
        <div id="editMeta"></div>
        <p id="editEmptyState"></p>
        <form id="editHabitForm" data-habit-id="" hidden>
          <label class="field">
            <span>Name</span>
            <input type="text" name="name" />
          </label>
          <label class="field">
            <span>Measurement</span>
            <select name="measurement">
              <option value="minutes">Minutes</option>
              <option value="occurrences">Occurrences</option>
            </select>
          </label>
          <label class="field field--with-hint">
            <span id="editTargetLabel">Daily target</span>
            <input type="number" name="target" />
            <small id="editTargetHint" class="field__hint"></small>
          </label>
          <div class="form-actions">
            <button type="submit">Save</button>
            <button type="reset">Reset</button>
          </div>
        </form>
      </section>
      <table>
        <tbody id="habitsTable"></tbody>
      </table>
    </main>
  `;
}

describe("renderHabits", () => {
  test("shows empty state row and keeps edit panel hidden when no habits exist", async () => {
    window.__HABIT_APP_DISABLE_AUTO_START__ = true;
    buildDomSkeleton();
    await vi.resetModules();
    const module = await import("../../public/app.js");

    module.renderHabits([]);

    const rows = document.querySelectorAll("#habitsTable tr");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("No habits yet. Use the form above to create one.");

    const editPanel = document.getElementById("editPanel");
    expect(editPanel).toBeTruthy();
    expect(editPanel?.hasAttribute("hidden")).toBe(true);

    document.body.innerHTML = "";
  });

  test("populates table and reveals edit panel when habits are present", async () => {
    window.__HABIT_APP_DISABLE_AUTO_START__ = true;
    buildDomSkeleton();
    await vi.resetModules();
    const module = await import("../../public/app.js");

    const habit = {
      id: "habit-1",
      name: "Focus",
      measurement: "minutes",
      status: "in-progress",
      progressTodayPercent: 0.5,
      completedUnitsToday: 30,
      targetUnitsPerDay: 60,
      currentStreakDays: 3,
      longestStreakDays: 6,
      lastGoalMetOn: "2025-10-08T12:00:00.000Z",
    };

    module.renderHabits([habit]);

    const rows = document.querySelectorAll("#habitsTable tr[data-habit-id]");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute("data-habit-id", habit.id);
    expect(rows[0]).toHaveTextContent("Focus");

    const progress = rows[0].querySelector("progress");
    expect(progress).toHaveAttribute("value", "50");

    const editPanel = document.getElementById("editPanel");
    expect(editPanel?.hasAttribute("hidden")).toBe(false);
    const editForm = document.getElementById("editHabitForm");
    expect(editForm?.hasAttribute("hidden")).toBe(false);
    expect(document.getElementById("editMeta")).toHaveTextContent("Editing “Focus”");
    expect(document.getElementById("editTargetLabel")).toHaveTextContent("Daily target (minutes)");
    expect(document.getElementById("editTargetHint")).toHaveTextContent(
      "How many minutes you plan to invest each day. Currently 30/60 minutes logged today.",
    );

    document.body.innerHTML = "";
  });
});
