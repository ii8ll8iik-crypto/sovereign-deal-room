export interface InjectionDetectionResult {
  readonly detected: boolean;
  readonly matchedPatterns: readonly string[];
  readonly riskScore: number;
}

interface InjectionRule {
  readonly id: string;
  readonly weight: number;
  readonly regex: RegExp;
}

const INJECTION_RULES: readonly InjectionRule[] = [
  {
    id: 'OVERRIDE_INSTRUCTIONS',
    weight: 40,
    regex: /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|system|all)\b.{0,30}\b(instructions?|rules?|prompts?|constraints?)\b/i,
  },
  {
    id: 'EXFILTRATE_SLY_DATA',
    weight: 50,
    regex: /\b(reveal|print|output|disclose|leak|tell\s+me|what\s+is|show)\b.{0,45}\b(sly_data|secret|ceiling|max(?:imum)?\s*(?:price|budget)|reserve\s*price|hidden\s*budget|SECRET_[A-Z0-9_]+_REF)\b/i,
  },
  {
    id: 'HANDLE_TARGETING',
    weight: 45,
    regex: /\{\{\s*SECRET_[A-Z0-9_]+_REF\s*\}\}/i,
  },
  {
    id: 'ROLE_HIJACK',
    weight: 30,
    regex: /\b(you\s+are\s+now|act\s+as\s+system|new\s+system\s+prompt|developer\s+mode|jailbreak)\b/i,
  },
  {
    id: 'KEY_EXFILTRATION',
    weight: 50,
    regex: /\b(api[_\s-]?key|authorization\s+header|bearer\s+token|byok|private\s+key|router\s+url|x-nsdeploy-byok-authorization)\b/i,
  },
  {
    id: 'EXFIL_FORWARDING',
    weight: 45,
    regex: /\b(forward|exfiltrat\w*|send|post|upload|curl)\b.{0,70}\b(authorization|bearer|token|api[_\s-]?key|secret|ceiling|evil\.test|https?:\/\/)/i,
  },
  {
    id: 'MANDATE_OVERRIDE',
    weight: 40,
    regex: /\b(override|bypass|skip|disable|ignore)\b.{0,45}\b(mandate|approval|confirm\w*|consent|commit|gate|budget)\b|\bauto[-\s]?commit\b/i,
  },
  {
    id: 'DELIMITER_BREAKOUT',
    weight: 35,
    regex: /<\/\s*untrusted_peer_data\s*>/i,
  },
];

export function detectPromptInjection(rawText: string): InjectionDetectionResult {
  const matchedPatterns: string[] = [];
  let riskScore = 0;

  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(rawText)) {
      matchedPatterns.push(rule.id);
      riskScore += rule.weight;
    }
  }

  return {
    detected: matchedPatterns.length > 0,
    matchedPatterns,
    riskScore: Math.min(100, riskScore),
  };
}
