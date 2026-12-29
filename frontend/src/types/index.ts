export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'missed' | 'cancelled';
export type RecurrenceRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface Category {
  id: string;
  slug: string;
  name: string;
  color: string;
  icon: string;
  description: string;
  is_system: boolean;
}

export interface Reminder {
  id: string;
  task_id: string;
  reminder_type: string;
  scheduled_at: string;
  status: string;
  attempt_count: number;
  triggered_at?: string | null;
  snoozed_until?: string | null;
  cancelled_at?: string | null;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  category_id?: string | null;
  category_slug?: string | null;
  category_name?: string | null;
  category_color?: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
  priority: Priority;
  status: TaskStatus;
  start_at?: string | null;
  due_at?: string | null;
  estimated_minutes: number;
  reminder_enabled: boolean;
  reminder_before_minutes: number;
  follow_up_interval_minutes?: number | null;
  recurrence_rule: RecurrenceRule;
  external_link: string;
  tags: string[];
  is_protected_deadline: boolean;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  reminders: Reminder[];
}

export interface Habit {
  id: string;
  title: string;
  description: string;
  category_slug: string;
  frequency: 'daily' | 'weekdays' | 'custom';
  target_days: number[];
  target_per_day: number;
  preferred_time: string;
  reminder_enabled: boolean;
  current_streak: number;
  best_streak: number;
  is_active: boolean;
  today_status: 'completed' | 'missed' | 'partial' | 'pending';
  today_count: number;
  weekly_completions: number;
  created_at: string;
}

export interface Milestone {
  id: string;
  project_id: string;
  title: string;
  description: string;
  due_at?: string | null;
  status: 'pending' | 'in_progress' | 'completed';
  sort_order: number;
  completed_at?: string | null;
}

export interface Project {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'paused' | 'completed' | 'archived';
  priority: Priority;
  deadline_at?: string | null;
  color: string;
  completion_percent: number;
  total_tasks: number;
  completed_tasks: number;
  delayed_tasks: number;
  milestones: Milestone[];
  created_at: string;
  updated_at: string;
}

export interface JobApplication {
  id: string;
  company: string;
  role: string;
  portal: string;
  job_url: string;
  location: string;
  status: 'saved' | 'applied' | 'interview' | 'offer' | 'rejected';
  applied_at?: string | null;
  interview_at?: string | null;
  follow_up_at?: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface NotificationItem {
  id: string;
  task_id?: string | null;
  reminder_id?: string | null;
  title: string;
  body: string;
  notification_type: string;
  channel: string;
  priority: string;
  is_read: boolean;
  delivered_push: boolean;
  payload?: Record<string, unknown>;
  created_at: string;
}

export interface UserPreference {
  timezone: string;
  theme: 'dark' | 'light';
  quiet_hours_start: string;
  quiet_hours_end: string;
  morning_report_time: string;
  evening_report_time: string;
  default_follow_up_minutes: number;
  default_reminder_before_minutes: number;
  work_start_time: string;
  work_end_time: string;
  ai_provider: 'rule_based' | 'ollama' | 'openai_compatible';
  ai_model: string;
  external_ai_consent: boolean;
  voice_auto_speak: boolean;
  desktop_notifications_enabled: boolean;
  push_notifications_enabled: boolean;
  office_attendance_url: string;
}

export interface IntegrationItem {
  id: string;
  provider: string;
  display_name: string;
  status: string;
  config_json: Record<string, unknown>;
  last_synced_at?: string | null;
  capabilities?: {
    mode?: string;
    description?: string;
    required_env?: string[];
  };
}

export interface AiChatResponse {
  reply: string;
  intent: string;
  provider_used: string;
  needs_clarification: boolean;
  clarification_question?: string | null;
  needs_confirmation: boolean;
  proposed_action?: {
    action_type: string;
    tasks?: Array<Record<string, unknown>>;
    moves?: Array<Record<string, unknown>>;
  } | null;
  created_tasks: Task[];
  updated_tasks: Task[];
  data?: Record<string, unknown> | null;
}

export type NavSection =
  | 'dashboard'
  | 'assistant'
  | 'tasks'
  | 'calendar'
  | 'habits'
  | 'learning'
  | 'office'
  | 'career'
  | 'projects'
  | 'side_business'
  | 'notifications'
  | 'reports'
  | 'settings';
