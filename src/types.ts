export type Scope = "private" | "shared";
export type MemoryKind = "dead-end" | "decision" | "fix" | "incident" | "note";
export type MemoryStatus = "active" | "pending-promotion" | "rejected";

export interface Provenance {
  agent: string;
  session: string;
  source: string;
  createdAt: string;
  promotedFrom?: string;
  approvedBy?: string;
}

export interface MemoryRecord {
  id: string;
  datapack: string;
  scope: Scope;
  kind: MemoryKind;
  title: string;
  body: string;
  tags: string[];
  status: MemoryStatus;
  redactions: number;
  tokens: number;
  provenance: Provenance;
}

export interface ConversationMessage {
  role: string;
  agent: string;
  text: string;
  at: string;
}

export interface Conversation {
  id: string;
  datapack: string;
  title: string;
  messages: ConversationMessage[];
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  datapack: string;
  memoryId?: string;
  detail: string;
}

export interface SearchHit {
  record: MemoryRecord;
  score: number;
  matchedTerms: string[];
}

export interface AddMemoryInput {
  datapack: string;
  scope?: Scope;
  kind: MemoryKind;
  title: string;
  body: string;
  tags?: string[];
  agent: string;
  session?: string;
  source?: string;
}
