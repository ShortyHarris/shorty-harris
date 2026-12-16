// Types for clientStyle.generated.js (generated from n8n/code/client-style.js). Hand-written:
// update this if the generated module's exports change.
export interface StyleRow {
  id?: string;
  sender_name?: string | null;
  style_prompt?: string | null;
  offer?: string | null;
  ask_type?: string | null;
  ask_value?: string | null;
  length?: string | null;
  example_email?: string | null;
}
export interface ClientRow {
  business_name?: string | null;
  business_type?: string | null;
  location?: string | null;
  representative_name?: string | null;
  contact_name?: string | null;
  website_url?: string | null;
}
export interface ProspectRow {
  business_name?: string | null;
  category?: string | null;
  location?: string | null;
  contact_name?: string | null;
}
export interface LengthSpec { words: [number, number]; paragraphs: string; fuSentences: string; fuRange: [number, number]; soft: [number, number] }

export function styleLength(style: StyleRow | null | undefined): LengthSpec;
export function styleSender(style: StyleRow | null | undefined, client: ClientRow | null | undefined): string;
export function styleRules(style: StyleRow | null | undefined): string[];
export function saysNoLinks(style: StyleRow | null | undefined): boolean;
export function saysNeverOpenWithProduct(style: StyleRow | null | undefined): boolean;
export function askLine(style: StyleRow): string;
export function closingDesc(style: StyleRow): string;
export function signOffLine(style: StyleRow, client: ClientRow): string;
export function buildFirstEmailPrompt(ctx: { style: StyleRow; client: ClientRow; prospect: ProspectRow; observation?: string }): string;
export function firstEmailStyleAppendix(style: StyleRow, client: ClientRow): string;
export function followUpStyle(style: StyleRow, client: ClientRow): string;
export function followUpSubject(style: StyleRow | null | undefined, businessName: string): string;
export function styleProblems(body: string, messageType: string, style: StyleRow, client: ClientRow): { hard: string[]; soft: string[] };
