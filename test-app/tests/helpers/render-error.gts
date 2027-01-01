import { render, resetOnerror, settled, setupOnerror } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import type { ComponentLike } from '@glint/template'

class Gate {
  @tracked isOpen = false
}

/**
 * Renders a template that must fail, and gives the message of each error.
 *
 * The first render is empty, and the template shows in the second one. A first render that fails
 * leaves a render root that Ember never removes: `renderComponent` gives the root to its owner
 * only after a render with no error. Ember then warns "Attempted to rerender, but the Ember
 * application has had an unrecoverable error" for each such root, at each render of each later
 * test.
 */
export async function renderError(Example: ComponentLike): Promise<string[]> {
  const gate = new Gate()
  const messages: string[] = []
  await render(<template>{{#if gate.isOpen}}<Example />{{/if}}</template>)
  setupOnerror(error => messages.push(String((error as Error).message)))
  try {
    gate.isOpen = true
    await settled()
  } finally {
    resetOnerror()
  }
  return messages
}
