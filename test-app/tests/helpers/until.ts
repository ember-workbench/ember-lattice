/**
 * Waits until an async read is true, for example a harness read after a server reply. The
 * `waitUntil` of `@ember/test-helpers` does not await its callback: a promise is always truthy.
 */
export async function until(
  read: () => Promise<boolean>,
  { timeout = 5000, message = 'the condition' }: { timeout?: number; message?: string } = {},
): Promise<void> {
  const deadline = Date.now() + timeout
  while (!(await read())) {
    if (Date.now() > deadline) throw new Error(`${message} was not true in ${timeout} ms.`)
    await new Promise(resolve => setTimeout(resolve, 16))
  }
}
