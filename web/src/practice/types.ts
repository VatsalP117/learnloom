// These mirror the views in internal/practice/view.go.
export type Outcome = "solved" | "missed" | "incomplete" | "unsure" | "no_attempt";
export type Result = "unaided" | "helped" | "mended" | "missed" | "unjudged";

export interface Skill {
  id: string;
  name: string;
}

export interface Feedback {
  diagnosisId: string;
  outcome: Outcome;
  unavailable: boolean;
  canRecheck: boolean;
  disputed: boolean;
  confidence: number | null;
  quote: string;
  break: string;
  mend: string;
  missing: string[];
  sources: { title: string; url: string }[];
  fullAnswer: string;
  next: "case" | "close";
}

export interface SummaryCase {
  setting: string;
  prompt: string;
  answer: string;
  quote: string;
  result: Result;
  help: "none" | "hint" | "follow_up";
}

export interface Summary {
  result: Result;
  objective: string;
  activeSeconds: number;
  cases: SummaryCase[];
}

export interface PracticeSession {
  id: string;
  subject: string;
  skill: Skill;
  step: "answer" | "checking" | "feedback" | "done";
  position: number;
  case: { setting: string; prompt: string };
  hint: string;
  followUp: string;
  answer: string;
  feedback: Feedback | null;
  summary: Summary | null;
  maxAnswerLength: number;
}

export interface SessionResult {
  sessionId: string;
  skillId: string;
  result: Result;
  completedAt: string;
}

export interface PracticeOverview {
  subject: string;
  reviewed: boolean;
  skills: Skill[];
  results: SessionResult[];
  next: { sessionId: string; skill: Skill } | null;
}
