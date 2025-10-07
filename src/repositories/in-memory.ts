import {
  Habit,
  HabitDetailsUpdate,
  HabitSeed,
  HabitStatus,
  createHabit,
  deleteHabit,
  listHabits,
  logHabitProgress,
  resetHabitProgress,
  resetHabits,
  rolloverHabits,
  updateHabitDetails,
  updateHabitStatus,
} from "../habits";
import { HabitRepository } from "./types";

export class InMemoryHabitRepository implements HabitRepository {
  private readonly habits: Habit[] = [];

  async create(input: HabitSeed): Promise<Habit> {
    return createHabit(this.habits, input);
  }

  async findAll(): Promise<Habit[]> {
    return listHabits(this.habits);
  }

  async addProgress(id: string, amount: number): Promise<Habit> {
    return logHabitProgress(this.habits, id, amount);
  }

  async changeStatus(id: string, status: HabitStatus): Promise<Habit> {
    return updateHabitStatus(this.habits, id, status);
  }

  async updateDetails(id: string, patch: HabitDetailsUpdate): Promise<Habit> {
    return updateHabitDetails(this.habits, id, patch);
  }

  async resetProgress(id: string): Promise<Habit> {
    return resetHabitProgress(this.habits, id);
  }

  async delete(id: string): Promise<void> {
    deleteHabit(this.habits, id);
  }

  async rolloverAll(): Promise<Habit[]> {
    return rolloverHabits(this.habits);
  }

  async clear(): Promise<void> {
    resetHabits(this.habits);
  }
}
