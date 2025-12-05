// test/agent.service.spec.ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { AgentService } from '../src/agent/agent.service';
import { AgentTaskStore } from '../src/agent/agent.task-store';
import { BrowserService } from '../src/browser/browser.service';
import { LlmService } from '../src/llm/llm.service';
import { AppConfigService } from '../src/config/config.service';
import { PageSnapshot } from '../src/browser/page-snapshot';
import { ToolCall } from '../src/tools/tool.types';
import { AgentState } from '../src/agent/agent.types';

// ---- Mocks ----

class MockBrowserService {
  async snapshot(): Promise<PageSnapshot> {
    return {
      url: 'https://example.com',
      title: 'Test Page',
      mainTextSample: 'Sample text',
      actionableElements: [],
    };
  }

  async navigate(url: string): Promise<string> {
    return `Mock navigate to ${url}`;
  }

  async clickByElementId(id: string): Promise<string> {
    return `Mock click ${id}`;
  }

  async typeIntoElementId(id: string, text: string): Promise<string> {
    return `Mock type into ${id}: ${text}`;
  }

  async scroll(direction: 'up' | 'down', distance = 800): Promise<string> {
    return `Mock scroll ${direction} ${distance}`;
  }

  async wait(ms: number): Promise<string> {
    return `Mock wait ${ms}`;
  }
}

type LlmStep = { thought: string; toolCall: ToolCall };

class MockLlmService {
  private scenario: LlmStep[] = [];
  private idx = 0;

  setScenario(steps: LlmStep[]) {
    this.scenario = steps;
    this.idx = 0;
  }

  async decideNextAction(input: {
    state: AgentState;
    page: PageSnapshot;
  }): Promise<{ thought: string; toolCall: ToolCall }> {
    if (this.scenario.length === 0) {
      // fallback: READ_PAGE
      return {
        thought: 'fallback READ_PAGE',
        toolCall: { tool: 'READ_PAGE', args: {} },
      };
    }
    const step = this.scenario[Math.min(this.idx, this.scenario.length - 1)];
    this.idx++;
    return {
      thought: step.thought,
      toolCall: step.toolCall,
    };
  }
}

const mockConfig: Partial<AppConfigService> = {
  openaiApiKey: 'test-key',
  model: 'test-model',
  maxSteps: 10,
  headless: true,
};

describe('AgentService', () => {
  let agentService: AgentService;
  let taskStore: AgentTaskStore;
  let mockLlm: MockLlmService;

  beforeEach(async () => {
    mockLlm = new MockLlmService();

    const moduleRef = await Test.createTestingModule({
      providers: [
        AgentService,
        AgentTaskStore,
        { provide: BrowserService, useClass: MockBrowserService },
        { provide: LlmService, useValue: mockLlm },
        { provide: AppConfigService, useValue: mockConfig },
      ],
    }).compile();

    agentService = moduleRef.get(AgentService);
    taskStore = moduleRef.get(AgentTaskStore);
  });

  it('should finish a simple task when LLM immediately returns FINISH', async () => {
    // arrange
    mockLlm.setScenario([
      {
        thought: 'Task is trivial, finishing immediately',
        toolCall: {
          tool: 'FINISH',
          args: { summary: 'done' },
        },
      },
    ]);

    // act
    const task = await agentService.startTask('simple task');

    // assert
    expect(task.status).toBe('finished');
    expect(task.pendingUserQuestion).toBeNull();
    expect(task.state.isFinished).toBe(true);
    expect(task.state.step).toBe(1);
    expect(task.state.events).toHaveLength(1);

    const event = task.state.events[0];
    expect(event.thought).toContain('Task is trivial');
    expect(event.toolCall).toContain('FINISH');
    expect(event.resultSummary).toContain('FINISHED');
  });

  it('should pause on ASK_USER and resume to FINISH after user answer', async () => {
    mockLlm.setScenario([
      {
        thought: 'Need user email before proceeding',
        toolCall: {
          tool: 'ASK_USER',
          args: { question: 'What is your email address?' },
        },
      },
    ]);

    const started = await agentService.startTask('order food to my address');

    expect(started.status).toBe('waiting_user');
    expect(started.pendingUserQuestion).toBe('What is your email address?');
    expect(started.state.isFinished).toBe(false);
    expect(started.state.events.length).toBeGreaterThanOrEqual(1);

    const lastEvent = started.state.events[started.state.events.length - 1];
    expect(lastEvent.toolCall).toContain('ASK_USER');
    expect(lastEvent.resultSummary).toContain('Agent asked user');

    const taskId = started.id;

    mockLlm.setScenario([
      {
        thought: 'User email received, finishing',
        toolCall: {
          tool: 'FINISH',
          args: { summary: 'order prepared' },
        },
      },
    ]);

    const resumed = await agentService.answerTask(taskId, 'user@example.com');

    expect(resumed.id).toBe(taskId);
    expect(resumed.status).toBe('finished');
    expect(resumed.pendingUserQuestion).toBeNull();
    expect(resumed.state.isFinished).toBe(true);

    const userAnswerEvent = resumed.state.events.find(
      (e) => e.thought === 'USER_ANSWER',
    );
    expect(userAnswerEvent).toBeDefined();
    expect(userAnswerEvent?.resultSummary).toContain('user@example.com');

    const last = resumed.state.events[resumed.state.events.length - 1];
    expect(last.toolCall).toContain('FINISH');
    expect(last.resultSummary).toContain('FINISHED');
  });
});
