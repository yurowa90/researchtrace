// Explicit candidate settings, not a claim of measured quality or account access.
export const aiModels = [
  { model: "gpt-6-luna", label: "기본 피드백 · GPT-6 Luna" },
  { model: "gpt-6.1-sol", label: "심화 피드백 · GPT-6.1 Sol" },
] as const;

export function openAISettings(model: string) {
  return aiModels.some((candidate) => candidate.model === model)
    ? { max_output_tokens: 4096, reasoning: { effort: "low" as const } }
    : { max_output_tokens: 1500 };
}

export type PersonalAIInput = {
  provider: "gemini" | "openai";
  model: string;
  key: string;
  prompt: string;
  confirmed: true;
};
