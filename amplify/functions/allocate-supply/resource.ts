import { defineFunction } from '@aws-amplify/backend';

export const allocateSupply = defineFunction({
  name: 'allocate-supply',
  entry: './handler.ts',
  timeoutSeconds: 20,
  memoryMB: 256,
});
