/**
 * Secret / PII redaction applied to every memory BEFORE it is written,
 * whether the destination is the local datapack file or Meko cloud.
 * A shared memory that leaks a credential is worse than no memory.
 */

interface Rule {
  type: string;
  pattern: RegExp;
}

const RULES: Rule[] = [
  { type: "private-key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { type: "bearer-token", pattern: /\bBearer\s+[A-Za-z0-9._\-+/=]{12,}/g },
  { type: "api-key", pattern: /\b(?:sk|pk|rk|api)[-_][A-Za-z0-9_\-]{16,}\b/g },
  { type: "github-token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { type: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { type: "jwt", pattern: /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{6,}\b/g },
  { type: "assignment-secret", pattern: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*\S+/gi },
  { type: "email", pattern: /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/g },
  { type: "card-number", pattern: /\b(?:\d[ \-]?){13,16}\d\b/g },
  { type: "phone", pattern: /(?<!\d)\+\d{1,3}[\s\-]?\d{3,4}[\s\-]?\d{3,4}[\s\-]?\d{3,4}(?!\d)/g },
];

export interface RedactionResult {
  text: string;
  count: number;
  types: string[];
}

export function redact(input: string): RedactionResult {
  let text = input;
  let count = 0;
  const types: string[] = [];
  for (const rule of RULES) {
    text = text.replace(rule.pattern, () => {
      count += 1;
      if (!types.includes(rule.type)) types.push(rule.type);
      return `[REDACTED:${rule.type}]`;
    });
  }
  return { text, count, types };
}

/** True if the text still contains anything a rule would catch. Used by tests/CI grep. */
export function containsSecret(input: string): boolean {
  return redact(input).count > 0;
}
