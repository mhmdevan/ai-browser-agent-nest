import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { BrowserModule } from './browser/browser.module';
import { LlmModule } from './llm/llm.module';
import { AgentModule } from './agent/agent.module';

@Module({
  imports: [ConfigModule, BrowserModule, LlmModule, AgentModule],
})
export class AppModule {}
