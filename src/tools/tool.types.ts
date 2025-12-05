export type ToolName =
  | 'READ_PAGE'
  | 'NAVIGATE'
  | 'CLICK'
  | 'TYPE'
  | 'SCROLL'
  | 'WAIT'
  | 'ASK_USER'
  | 'FINISH';

export interface ToolCall {
  tool: ToolName;
  args: Record<string, unknown>;
}

export interface ToolResult {
  tool: ToolName;
  success: boolean;
  observation: string;
}
