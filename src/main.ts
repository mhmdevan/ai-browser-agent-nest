import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'error', 'warn', 'debug'],
  });

  app.setGlobalPrefix('api');

  // --- Swagger config ---
  const swaggerConfig = new DocumentBuilder()
    .setTitle('AI Browser Agent')
    .setDescription(
      'Autonomous AI agent that controls a browser (NestJS + Playwright + OpenAI)',
    )
    .setVersion('0.1.0')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);
  // -----------------------

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  Logger.log(`AI Browser Agent API running on http://localhost:${port}/api`);
  Logger.log(`Swagger UI: http://localhost:${port}/api/docs`);
}
bootstrap();
