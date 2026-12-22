import { SITE_ACTIONS } from '../actions.js';

window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'oaw:list_actions') {
    event.source?.postMessage(
      { type: 'oaw:actions_schema', actions: SITE_ACTIONS },
      event.origin || '*',
    );
  }
});
