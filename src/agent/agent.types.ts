// src/agent/agent.types.ts
import { ToolResult } from '../tools/tool.types';

export interface AgentGoal {
  originalUserTask: string;
}

export interface AgentEvent {
  step: number;
  thought: string;
  toolCall: string;
  resultSummary: string;
}

export interface AgentState {
  goal: AgentGoal;
  step: number;
  events: AgentEvent[];
  lastToolResult?: ToolResult;
  isFinished: boolean;
}

export type AgentTaskStatus = 'running' | 'waiting_user' | 'finished';

export interface AgentTask {
  id: string;
  status: AgentTaskStatus;
  state: AgentState;
  pendingUserQuestion: string | null;
  createdAt: Date;
  updatedAt: Date;
}
