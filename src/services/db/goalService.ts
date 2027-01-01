import { supabase, isSupabaseConfigured } from '../supabase';
import {
  FinancialGoal,
  GoalInput,
  GoalLifecycleStatus,
  GoalType,
} from '../../models/financialGoals';

type FinancialGoalRow = {
  id: string;
  user_id: string;
  name: string;
  goal_type: string;
  target_amount: string | number;
  initial_progress: string | number;
  target_date: string | null;
  monthly_allocation: string | number;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

function rowToGoal(row: FinancialGoalRow): FinancialGoal {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    goal_type: (row.goal_type as GoalType) || 'custom',
    target_amount: Number(row.target_amount),
    initial_progress: Number(row.initial_progress || 0),
    target_date: row.target_date,
    monthly_allocation: Number(row.monthly_allocation || 0),
    status: (row.status as GoalLifecycleStatus) || 'in_progress',
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const goalService = {
  async fetchGoals(userId: string): Promise<FinancialGoal[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('financial_goals')
        .select(
          'id, user_id, name, goal_type, target_amount, initial_progress, target_date, monthly_allocation, status, notes, created_at, updated_at'
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('goalService.fetchGoals error:', error.message);
        return [];
      }

      return (data || []).map((row: any) => rowToGoal(row));
    } catch (err) {
      console.warn('goalService.fetchGoals exception:', err);
      return [];
    }
  },

  async createGoal(userId: string, input: GoalInput): Promise<FinancialGoal | null> {
    if (!isSupabaseConfigured) return null;
    try {
      const payload = {
        user_id: userId,
        name: input.name.trim(),
        goal_type: input.goal_type,
        target_amount: input.target_amount,
        initial_progress: input.initial_progress ?? 0,
        target_date: input.target_date || null,
        monthly_allocation: input.monthly_allocation ?? 0,
        status: input.status || 'in_progress',
        notes: input.notes || null,
      };

      const { data, error } = await supabase
        .from('financial_goals')
        .insert(payload)
        .select('*')
        .single();

      if (error) {
        console.warn('goalService.createGoal error:', error.message);
        return null;
      }

      return data ? rowToGoal(data) : null;
    } catch (err) {
      console.warn('goalService.createGoal exception:', err);
      return null;
    }
  },

  async updateGoal(
    userId: string,
    goalId: string,
    updates: Partial<GoalInput>
  ): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };

      if (updates.name !== undefined) payload.name = updates.name.trim();
      if (updates.goal_type !== undefined) payload.goal_type = updates.goal_type;
      if (updates.target_amount !== undefined) payload.target_amount = updates.target_amount;
      if (updates.initial_progress !== undefined) payload.initial_progress = updates.initial_progress;
      if (updates.target_date !== undefined) payload.target_date = updates.target_date || null;
      if (updates.monthly_allocation !== undefined) payload.monthly_allocation = updates.monthly_allocation;
      if (updates.status !== undefined) payload.status = updates.status;
      if (updates.notes !== undefined) payload.notes = updates.notes || null;

      const { error } = await supabase
        .from('financial_goals')
        .update(payload)
        .eq('id', goalId)
        .eq('user_id', userId);

      if (error) {
        console.warn('goalService.updateGoal error:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('goalService.updateGoal exception:', err);
      return false;
    }
  },

  async deleteGoal(userId: string, goalId: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const { error } = await supabase
        .from('financial_goals')
        .delete()
        .eq('id', goalId)
        .eq('user_id', userId);

      if (error) {
        console.warn('goalService.deleteGoal error:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('goalService.deleteGoal exception:', err);
      return false;
    }
  },

  async updateGoalStatus(
    userId: string,
    goalId: string,
    status: GoalLifecycleStatus
  ): Promise<boolean> {
    return this.updateGoal(userId, goalId, { status });
  },
};
