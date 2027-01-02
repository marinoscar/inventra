// `/api/products/:id/completion`: what is missing of an item, and what added files say.
export interface Missing {
  key: string;
  label: string;
}
export interface CompletionDetail {
  keys: string[];
  label: string;
  value: string;
  question: { title: string; text: string; take: string; keep: string } | null;
  evidenceId: string;
  page: number;
  from: string;
}
export interface Completion {
  id: string;
  status: 'waiting' | 'done' | 'failed';
  evidenceIds: string[];
  details: CompletionDetail[];
  different: { shows: string } | null;
  otherLines: number;
}
export interface ItemCompletion {
  missing: Missing[];
  completion: Completion | null;
}
export interface IncompleteItem {
  productId: string;
  name: string;
  missing: Missing[];
}
