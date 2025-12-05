// src/agent/agent.module.ts
import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { BrowserModule } from '../browser/browser.module';
import { LlmModule } from '../llm/llm.module';
import { ConfigModule } from '../config/config.module';
import { AgentTaskStore } from './agent.task-store';

@Module({
  imports: [BrowserModule, LlmModule, ConfigModule],
  controllers: [AgentController],
  providers: [AgentService, AgentTaskStore],
})
export class AgentModule {}
