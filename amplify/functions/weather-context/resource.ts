import { defineFunction } from '@aws-amplify/backend';

export const weatherContext = defineFunction({
  name: 'weather-context',
  entry: './handler.ts',
  timeoutSeconds: 10,
  memoryMB: 256,
});
