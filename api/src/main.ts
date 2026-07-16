import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';

const parseOrigins = (value: string | undefined): string[] =>
  (value || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const allowedOrigins = [
    ...parseOrigins(process.env.FRONTEND_URL || 'http://localhost:4200'),
    // The browser extension calls the API from a `chrome-extension://<id>`
    // origin. IDs are env-configured (EXTENSION_ORIGINS) rather than hardcoded
    // so dev/unpacked and published builds can differ.
    ...parseOrigins(process.env.EXTENSION_ORIGINS),
  ];
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    // Explicit so the OPTIONS preflight the extension sends (it sets
    // Authorization + Content-Type, which makes the request non-simple) is
    // answered rather than falling through to the router.
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  const port = process.env.PORT || 3000;
  await app.listen(port);
  Logger.log(
    `🚀 Application is running on: http://localhost:${port}/graphql`,
  );
}

bootstrap();
