// src/agent/agent.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { BrowserService } from '../browser/browser.service';
import { LlmService } from '../llm/llm.service';
import { AppConfigService } from '../config/config.service';
import {
  AgentEvent,
  AgentState,
  AgentTask,
  AgentTaskStatus,
} from './agent.types';
import { ContextManager } from './context.manager';
import { ToolCall, ToolResult } from '../tools/tool.types';
import { AgentTaskStore } from './agent.task-store';

export interface RunLoopResult {
  state: AgentState;
  userQuestion: string | null;
  finished: boolean;
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);
  private readonly ctxManager = new ContextManager();

  constructor(
    private readonly browser: BrowserService,
    private readonly llm: LlmService,
    private readonly config: AppConfigService,
    private readonly taskStore: AgentTaskStore,
  ) {}

  /**
   * Start a new agent task from scratch.
   * Runs the agent loop until it either:
   *  - finishes, or
   *  - needs additional information from the user (ASK_USER).
   */
  async startTask(task: string): Promise<AgentTask> {
    const initialState: AgentState = {
      goal: { originalUserTask: task },
      step: 0,
      events: [],
      isFinished: false,
    };

    const { state, userQuestion, finished } = await this.runLoop(initialState);

    const status: AgentTaskStatus = finished
      ? 'finished'
      : userQuestion
        ? 'waiting_user'
        : 'running';

    const created = this.taskStore.create({
      state,
      status,
      pendingUserQuestion: userQuestion,
    });

    this.logger.log(
      `Started task ${created.id} (status=${created.status}, finished=${finished})`,
    );

    return created;
  }

  /**
   * Resume an existing task after the user has provided an answer
   * to a previous ASK_USER question.
   */
  async answerTask(taskId: string, answer: string): Promise<AgentTask> {
    const existing = this.taskStore.get(taskId);
    if (!existing) {
      throw new Error(`Task ${taskId} not found`);
    }
    if (existing.status !== 'waiting_user') {
      throw new Error(
        `Task ${taskId} is not waiting for user input (status=${existing.status})`,
      );
    }

    let state = existing.state;

    // Record the user answer as an event so LLM sees it in the history summary.
    const nextStep = state.step + 1;
    const answerEvent: AgentEvent = {
      step: nextStep,
      thought: 'USER_ANSWER',
      toolCall: 'USER_ANSWER',
      resultSummary: `User answered: ${answer}`,
    };

    state = this.ctxManager.addEvent(state, answerEvent);
    state.step = nextStep;

    const {
      state: newState,
      userQuestion,
      finished,
    } = await this.runLoop(state);

    const newStatus: AgentTaskStatus = finished
      ? 'finished'
      : userQuestion
        ? 'waiting_user'
        : 'running';

    const updated = this.taskStore.update(taskId, {
      state: newState,
      status: newStatus,
      pendingUserQuestion: userQuestion,
    });

    this.logger.log(
      `Resumed task ${updated.id} (status=${updated.status}, finished=${finished})`,
    );

    return updated;
  }

  /**
   * Internal agent loop: executes multiple steps until:
   *  - FINISH tool is returned
   *  - ASK_USER tool is returned
   *  - or maxSteps is reached
   */
  private async runLoop(initialState: AgentState): Promise<RunLoopResult> {
    let state = initialState;
    let pendingUserQuestion: string | null = null;

    for (let i = 0; i < this.config.maxSteps; i++) {
      state.step += 1;
      this.logger.log(`STEP ${state.step}`);

      const page = await this.browser.snapshot();
      this.logger.debug(`Page: ${page.title} | ${page.url}`);

      const { thought, toolCall } = await this.llm.decideNextAction({
        state,
        page,
      });

      this.logger.log(`Thought: ${thought}`);
      this.logger.log(
        `Tool: ${toolCall.tool} ${JSON.stringify(toolCall.args)}`,
      );

      const result = await this.executeTool(toolCall);
      this.logger.log(`Observation: ${result.observation}`);

      const event: AgentEvent = {
        step: state.step,
        thought,
        toolCall: `${toolCall.tool} ${JSON.stringify(toolCall.args)}`,
        resultSummary: result.observation,
      };

      state = this.ctxManager.addEvent(state, event);
      state.lastToolResult = result;

      if (toolCall.tool === 'FINISH') {
        state.isFinished = true;
        break;
      }

      if (toolCall.tool === 'ASK_USER') {
        // Stop the loop and return question to the caller
        pendingUserQuestion = String(
          toolCall.args.question ?? 'Agent needs additional information',
        );
        break;
      }
    }

    return {
      state,
      userQuestion: pendingUserQuestion,
      finished: state.isFinished,
    };
  }

  private async executeTool(call: ToolCall): Promise<ToolResult> {
    try {
      switch (call.tool) {
        case 'READ_PAGE': {
          const snap = await this.browser.snapshot();
          return {
            tool: call.tool,
            success: true,
            observation: `Page "${snap.title}" with ${snap.actionableElements.length} actionable elements`,
          };
        }
        case 'NAVIGATE': {
          const url = String(call.args.url ?? '');
          const obs = await this.browser.navigate(url);
          return { tool: call.tool, success: true, observation: obs };
        }
        case 'CLICK': {
          const id = String(call.args.elementId ?? '');
          const obs = await this.browser.clickByElementId(id);
          return { tool: call.tool, success: true, observation: obs };
        }
        case 'TYPE': {
          const id = String(call.args.elementId ?? '');
          const text = String(call.args.text ?? '');
          const obs = await this.browser.typeIntoElementId(id, text);
          return { tool: call.tool, success: true, observation: obs };
        }
        case 'SCROLL': {
          const direction = (call.args.direction as 'up' | 'down') ?? 'down';
          const obs = await this.browser.scroll(direction);
          return { tool: call.tool, success: true, observation: obs };
        }
        case 'WAIT': {
          const ms = Number(call.args.ms ?? 1000);
          const obs = await this.browser.wait(ms);
          return { tool: call.tool, success: true, observation: obs };
        }
        case 'ASK_USER': {
          const question = String(
            call.args.question ?? 'Need user input from user',
          );
          return {
            tool: call.tool,
            success: true,
            observation: `Agent asked user: ${question}`,
          };
        }
        case 'FINISH': {
          const summary = String(call.args.summary ?? 'Finished');
          return {
            tool: call.tool,
            success: true,
            observation: `FINISHED: ${summary}`,
          };
        }
        default:
          return {
            tool: call.tool,
            success: false,
            observation: `Unknown tool ${call.tool}`,
          };
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unknown error executing tool';
      this.logger.error(`Tool ${call.tool} failed: ${msg}`);
      return {
        tool: call.tool,
        success: false,
        observation: `Tool ${call.tool} failed: ${msg}`,
      };
    }
  }
}
