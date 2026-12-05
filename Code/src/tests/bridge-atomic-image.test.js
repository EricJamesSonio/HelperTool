test('a task left in the composer with no new user turn is sent without a second upload', async () => {
  const { runner, job, page } = harness({ sentChecks: [NO_TURN] });
  const resent = [];
  runner._waitReady = async () => true;
  runner._captureBaseline = async () => {};
  runner._resubmitComposer = async (_job, text) => { resent.push(text); return { ok: true }; };
  assert.equal(await runner._sendWithImages(job, PROMPT, [IMAGE]), true);
  assert.deepEqual(resent, [PROMPT]);
  assert.equal(page.atomic.length, 1);
});