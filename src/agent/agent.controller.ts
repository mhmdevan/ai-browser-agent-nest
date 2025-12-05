// src/agent/agent.controller.ts
import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { AgentService } from './agent.service';
import { AgentState, AgentTask, AgentTaskStatus } from './agent.types';
import { ApiBody, ApiOkResponse, ApiTags, ApiOperation } from '@nestjs/swagger';

class StartTaskDto {
  task!: string;
}

class StartTaskResponseDto {
  taskId!: string;
  status!: AgentTaskStatus;
  pendingUserQuestion!: string | null;
  state!: AgentState;
}

class AnswerTaskDto {
  taskId!: string;
  answer!: string;
}

class AnswerTaskResponseDto extends StartTaskResponseDto {}

@ApiTags('agent')
@Controller('agent')
export class AgentController {
  constructor(private readonly agentService: AgentService) {}

  @Post('start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start a new browser-agent task',
    description:
      'Launches a new autonomous browser session for the given natural language task. The agent runs until it either finishes or needs additional information from the user.',
  })
  @ApiBody({
    type: StartTaskDto,
    examples: {
      spamCleanup: {
        summary: 'Email spam cleanup',
        value: {
          task: 'Прочитай последние 10 писем в яндекс почте и удали спам',
        },
      },
      hhSearch: {
        summary: 'Job search on hh.ru',
        value: {
          task: 'Найди 3 подходящие вакансии AI-инженера на hh.ru и откликнись на них',
        },
      },
    },
  })
  @ApiOkResponse({
    type: StartTaskResponseDto,
    description:
      'Created task with current agent state and optional pending question for the user',
  })
  async start(@Body() dto: StartTaskDto): Promise<StartTaskResponseDto> {
    if (!dto.task || dto.task.trim().length === 0) {
      throw new Error('task is required');
    }

    const task: AgentTask = await this.agentService.startTask(dto.task.trim());
    return {
      taskId: task.id,
      status: task.status,
      pendingUserQuestion: task.pendingUserQuestion,
      state: task.state,
    };
  }

  @Post('answer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Resume a task after answering an ASK_USER question',
    description:
      'Provides an answer to the agent when it previously requested additional information, and resumes the agent loop from that point.',
  })
  @ApiBody({
    type: AnswerTaskDto,
    examples: {
      addressExample: {
        summary: 'Provide delivery address for a food order',
        value: {
          taskId: 'TASK_ID_FROM_START',
          answer:
            'Адрес доставки: Москва, ул. Пушкина, дом Колотушкина, кв. 10',
        },
      },
    },
  })
  @ApiOkResponse({
    type: AnswerTaskResponseDto,
    description:
      'Updated task with new agent state and possibly a new question or finished status',
  })
  async answer(@Body() dto: AnswerTaskDto): Promise<AnswerTaskResponseDto> {
    if (!dto.taskId || dto.taskId.trim().length === 0) {
      throw new Error('taskId is required');
    }
    if (!dto.answer || dto.answer.trim().length === 0) {
      throw new Error('answer is required');
    }

    const task = await this.agentService.answerTask(
      dto.taskId.trim(),
      dto.answer.trim(),
    );

    return {
      taskId: task.id,
      status: task.status,
      pendingUserQuestion: task.pendingUserQuestion,
      state: task.state,
    };
  }

  /**
   * Optional: keep /run as a one-shot helper for quick local testing.
   * It just calls start() under the hood.
   */
  @Post('run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'One-shot run helper (starts a new task)',
    description:
      'Convenience endpoint that behaves like /agent/start. Returns taskId so you can later resume with /agent/answer when ASK_USER is triggered.',
  })
  async run(@Body() dto: StartTaskDto): Promise<StartTaskResponseDto> {
    return this.start(dto);
  }
}
