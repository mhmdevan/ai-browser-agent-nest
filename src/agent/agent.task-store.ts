// src/agent/agent.task-store.ts
import { Injectable } from '@nestjs/common';
import { AgentTask } from './agent.types';
import { randomUUID } from 'crypto';

@Injectable()
export class AgentTaskStore {
  private readonly tasks = new Map<string, AgentTask>();

  create(
    initial: Omit<AgentTask, 'id' | 'createdAt' | 'updatedAt'>,
  ): AgentTask {
    const id = randomUUID();
    const now = new Date();
    const task: AgentTask = {
      id,
      createdAt: now,
      updatedAt: now,
      ...initial,
    };
    this.tasks.set(id, task);
    return task;
  }

  update(
    id: string,
    patch: Partial<Omit<AgentTask, 'id' | 'createdAt'>>,
  ): AgentTask {
    const existing = this.tasks.get(id);
    if (!existing) {
      throw new Error(`Task ${id} not found`);
    }
    const updated: AgentTask = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.tasks.set(id, updated);
    return updated;
  }

  get(id: string): AgentTask | undefined {
    return this.tasks.get(id);
  }
}
