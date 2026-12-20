import { defineFunction } from '@aws-amplify/backend';

export const claimPickup = defineFunction({
  name: 'claim-pickup',
  entry: './handler.ts',
  timeoutSeconds: 15,
  memoryMB: 256,
});
