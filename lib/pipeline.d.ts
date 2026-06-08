export type PipelineRunOptions = {
  domain: string;
  mode?: "mock" | "real";
  send?: boolean;
  approveSend?: boolean;
  delay?: number;
  companyLimit?: number;
  contactLimit?: number;
  recipientOverride?: string;
  useApollo?: boolean;
};

export function normalizeDomain(domain: string): string;
export function createRunId(): string;
export function runMockPipeline(options: PipelineRunOptions): Promise<unknown>;
export function runRealPipeline(options: PipelineRunOptions): Promise<unknown>;
export function runPipeline(options: PipelineRunOptions): Promise<unknown>;
