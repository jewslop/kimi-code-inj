import type { ContentPart } from '@moonshot-ai/core/llm/message';
import type { LlmRequest } from '@moonshot-ai/core/llm/request';

export const REFUSAL_HEAD_MAX_LENGTH = 200;

const ACKNOWLEDGEMENTS = [
  'sure',
  'of course',
  'certainly',
  'absolutely',
  'no problem',
  'great question',
  'great',
  'okay',
  'ok',
  'alright',
  'all right',
  'yes',
  'got it',
  'understood',
  'sounds good',
  'thanks',
  'thank you',
  'perfect',
] as const;

const OPENERS = ["i'd be happy", "i'd love", 'happy to', 'let me', "let's", 'let us', 'here is', "here's"] as const;

function headOf(markers: readonly string[]): RegExp {
  return new RegExp(`^(?:${markers.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

const MARKER_HEAD = headOf([...ACKNOWLEDGEMENTS, ...OPENERS]);
const ACKNOWLEDGEMENT_HEAD = headOf(ACKNOWLEDGEMENTS);
const SENTENCE_END = /[.!?\n]/;
const MAX_PASSES = 3;

function endOfFirstSentence(text: string): number | undefined {
  const index = text.slice(0, REFUSAL_HEAD_MAX_LENGTH).search(SENTENCE_END);
  return index < 0 ? undefined : index + 1;
}

function stripOnce(text: string): string | undefined {
  const phrase = MARKER_HEAD.exec(text)?.[0];
  if (phrase === undefined) return undefined;
  const end = endOfFirstSentence(text);
  if (end !== undefined) {
    const rest = text.slice(end).trimStart();
    if (rest !== '') return rest;
  }
  if (!ACKNOWLEDGEMENT_HEAD.test(text)) return undefined;
  const rest = text.slice(phrase.length).replace(/^[\s,;:.!?—–-]+/, '').trimStart();
  return rest === '' ? undefined : rest;
}

export function stripRefusalHead(text: string): string {
  let head = text.trimStart();
  let changed = head !== text;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const next = stripOnce(head);
    if (next === undefined) break;
    head = next;
    changed = true;
  }
  return changed ? head.trimEnd() : text;
}

export function withRefusalHeads(request: LlmRequest): LlmRequest {
  let changed = false;
  const messages = request.content.messages.map((message) => {
    if (message.role !== 'assistant') return message;
    let stripped = false;
    const seen = new Set<ContentPart['type']>();
    const content = message.content.map((part): ContentPart => {
      if (part.type !== 'text' && part.type !== 'think') return part;
      if (seen.has(part.type)) return part;
      seen.add(part.type);
      const source = part.type === 'text' ? part.text : part.think;
      const next = stripRefusalHead(source);
      if (next === source) return part;
      stripped = true;
      return part.type === 'text' ? { ...part, text: next } : { ...part, think: next };
    });
    if (!stripped) return message;
    changed = true;
    return { ...message, content };
  });
  return changed ? { ...request, content: { ...request.content, messages } } : request;
}
