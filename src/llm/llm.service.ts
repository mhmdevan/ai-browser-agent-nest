import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import { AppConfigService } from '../config/config.service';
import { SYSTEM_PROMPT } from './prompts';
import { ToolCall } from '../tools/tool.types';
import { AgentState } from '../agent/agent.types';
import { PageSnapshot } from '../browser/page-snapshot';

@Injectable()
export class LlmService {
  private client: OpenAI;

  constructor(private readonly config: AppConfigService) {
    this.client = new OpenAI({ apiKey: this.config.openaiApiKey });
  }

  async decideNextAction(input: {
    state: AgentState;
    page: PageSnapshot;
  }): Promise<{ thought: string; toolCall: ToolCall }> {
    const { state, page } = input;

    const historySummary = state.events
      .slice(-8)
      .map(
        (e) =>
          `#${e.step} thought=${e.thought} | tool=${e.toolCall} | result=${e.resultSummary}`,
      )
      .join('\n');

    const userPayload = {
      goal: state.goal.originalUserTask,
      currentPage: {
        url: page.url,
        title: page.title,
        mainTextSample: page.mainTextSample,
        actionableElements: page.actionableElements,
      },
      history: historySummary,
    };

    const response = await this.client.chat.completions.create({
      model: this.config.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(userPayload) },
      ],
      temperature: 0.2,
      max_tokens: 600,
    });

    const raw = response.choices[0]?.message?.content ?? '';
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      parsed = {
        thought: 'Model output invalid JSON; fallback to READ_PAGE',
        tool: 'READ_PAGE',
        args: {},
      };
    }

    const toolCall: ToolCall = {
      tool: parsed.tool,
      args: parsed.args ?? {},
    };

    return {
      thought: parsed.thought ?? '',
      toolCall,
    };
  }
}
