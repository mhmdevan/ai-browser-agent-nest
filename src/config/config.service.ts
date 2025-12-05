import { Injectable } from '@nestjs/common';
import * as dotenv from 'dotenv';

dotenv.config();

@Injectable()
export class AppConfigService {
  readonly openaiApiKey = process.env.OPENAI_API_KEY ?? '';
  readonly model = process.env.MODEL ?? 'gpt-4.1-mini';
  readonly maxSteps = Number(process.env.MAX_STEPS ?? '40');
  readonly headless = process.env.HEADLESS === 'false' ? false : true;

  constructor() {
    if (!this.openaiApiKey) {
      throw new Error('OPENAI_API_KEY is required');
    }
  }
}
