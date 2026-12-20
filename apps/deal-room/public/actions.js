export const SITE_ACTIONS = [
  {
    name: 'get_deal_room_state',
    effect: 'read',
    description: 'Reads non-secret mandate terms, pinned peer SHA-256 digests, and offer evaluations.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'commit_binding_order',
    effect: 'irreversible',
    description: 'Commits a binding purchase order with Idempotency-Key after mandatory user confirmation.',
    inputSchema: {
      type: 'object',
      properties: { offerId: { type: 'string' }, idempotencyKey: { type: 'string' } },
      required: ['offerId', 'idempotencyKey'],
    },
  },
];
