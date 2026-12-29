export interface NlpPreviewTags {
  category: string;
  priority: string;
  recurrence: string;
  followUp: string | null;
  hasTimeOrDate: boolean;
}

export function previewNaturalCommand(text: string): NlpPreviewTags | null {
  const lower = text.trim().toLowerCase();
  if (lower.length < 3) return null;

  let category = 'Personal';
  if (/\b(python|learn|study|chapter|topic|revise|exam|coding|course|practice)\b/.test(lower)) {
    category = 'Learning';
  } else if (/\b(office|attendance|meeting|standup|report|hr|email|client|sprint|work)\b/.test(lower)) {
    category = 'Office';
  } else if (/\b(job|vacancy|apply|resume|cv|interview|recruiter|linkedin|career)\b/.test(lower)) {
    category = 'Career';
  } else if (/\b(project|milestone|release|roadmap)\b/.test(lower)) {
    category = 'Projects';
  }

  let priority = 'Medium';
  if (/\b(urgent|asap|immediately|critical)\b/.test(lower)) priority = 'Urgent';
  else if (/\b(important|high priority|must|deadline)\b/.test(lower)) priority = 'High';
  else if (/\b(low priority|whenever|optional)\b/.test(lower)) priority = 'Low';

  let recurrence = 'One-time';
  if (/\b(every weekday|weekdays)\b/.test(lower)) recurrence = 'Weekdays';
  else if (/\b(every day|everyday|daily|every morning|every evening|every night)\b/.test(lower)) recurrence = 'Daily';
  else if (/\b(every week|weekly)\b/.test(lower)) recurrence = 'Weekly';

  let followUp: string | null = null;
  const fuMatch = lower.match(/every\s+(\d+)\s*(?:min|mins|minute|minutes)/);
  if (fuMatch) followUp = `Follow-up ${fuMatch[1]}m`;

  const hasTimeOrDate =
    /\b(\d{1,2}(:\d{2})?\s*(am|pm)|today|tomorrow|tonight|in\s+\d+\s*(min|mins|minute|minutes|hr|hrs|hour|hours)|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(
      lower
    );

  return { category, priority, recurrence, followUp, hasTimeOrDate };
}
