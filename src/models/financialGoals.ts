export type GoalType =
  | 'emergency_fund'
  | 'gadget'
  | 'education'
  | 'travel'
  | 'business_capital'
  | 'skill_capital'
  | 'investment_capital'
  | 'asset_purchase'
  | 'income_target'
  | 'custom';

export type GoalLifecycleStatus =
  | 'in_progress'
  | 'completed'
  | 'paused'
  | 'abandoned';

export type DeadlineStatus =
  | 'ON_TRACK'
  | 'DELAYED'
  | 'NO_DEADLINE';

export type FinancialGoal = {
  id: string;
  user_id: string;
  name: string;
  goal_type: GoalType;
  target_amount: number;
  initial_progress: number;
  target_date: string | null; // ISO YYYY-MM-DD
  monthly_allocation: number;
  status: GoalLifecycleStatus;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type GoalWithProjection = FinancialGoal & {
  current_progress: number;
  remaining_target: number;
  progress_percentage: number;
  projected_months: number | null;
  projected_completion_date: string | null;
  /** Months left until target_date; null when no deadline is set. */
  months_until_deadline: number | null;
  deadline_status: DeadlineStatus;
  attributed_transaction_count: number;
  is_target_met: boolean;
};

export type GoalInput = Omit<FinancialGoal, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

export type GoalsSummary = {
  totalGoalsCount: number;
  activeGoalsCount: number;
  completedGoalsCount: number;
  pausedGoalsCount: number;
  totalMonthlyAllocation: number; // Canonical G_total (active in_progress only)
  totalTargetAmount: number;
  totalCurrentProgress: number;
};

export type GoalTradeOffImpact = {
  goalId: string;
  originalAllocation: number;
  newAllocation: number;
  deltaSafeToSpend: number;
  newShortfall: number;
  originalProjectedMonths: number | null;
  newProjectedMonths: number | null;
  originalProjectedDate: string | null;
  newProjectedDate: string | null;
  hasCollision: boolean;
};
