import { Habit, HabitDetailsUpdate, HabitSeed, HabitStatus } from "../habits";

export interface HabitRepository {
  create(input: HabitSeed): Promise<Habit>;
  findAll(): Promise<Habit[]>;
  findArchived(): Promise<Habit[]>;
  addProgress(id: string, amount: number): Promise<Habit>;
  changeStatus(id: string, status: HabitStatus): Promise<Habit>;
  updateDetails(id: string, patch: HabitDetailsUpdate): Promise<Habit>;
  resetProgress(id: string): Promise<Habit>;
  rolloverAll(): Promise<Habit[]>;
  delete(id: string): Promise<void>;
  /**
   * Utility intended for tests or maintenance tasks. Implementations may no-op in production.
   */
  clear(): Promise<void>;
}
