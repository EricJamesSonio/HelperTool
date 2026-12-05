  async _verifySentMessage(job, text, imageCount, baselineTurns) {
    const { user } = this._selectors(job);
    if (!user) return true;
    const polls = Number.isInteger(this.sentCheckPolls) ? this.sentCheckPolls : SENT_CHECK_POLLS;
    const pollMs = Number.isFinite(this.sentCheckPollMs) ? this.sentCheckPollMs : SENT_CHECK_POLL_MS;
    let check = null;
    for (let i = 0; i < polls; i += 1) {
      check = await this._readSentMessage(job, text, imageCount);
      if (check.reason === 'no_user_selector' || check.reason === 'sent_check_failed') return true;
      if (check.ok === true) return true;
      await this._sleep(pollMs);
    }
    const turns = Number(check && check.turns);
    if (!check || baselineTurns < 0 || !(turns > baselineTurns)) {
      const state = await this._readComposerState(job);
      const chipFloor = Number(job.chipBaseline) || 0;
      const textLeft = !!state && composerHolds(state.text, text);
      const chipLeft = !!state && Number(state.chips) > chipFloor;
      if (!textLeft && !chipLeft) return true;
      this._reportAttachDiagnostic(job, 0, {
        reason: 'post_send_text_missing',
        detail: 'the task is still in the composer after sending; sending it without uploading again',
      });
      job.postSendTextResent = true;
      if (await this._waitReady(job, CORRECTIVE_READY_TIMEOUT_MS)) {
        await this._captureBaseline(job);
        const sent = await this._resubmitComposer(job, textLeft ? text : '', textLeft ? 0 : chipFloor + 1);
        if (sent.ok === true) return true;
      }
      job.lastImageSendReason = 'post_send_text_missing';
      return false;
    }
    const attachments = Number(check.attachments) || 0;
    if (attachments < imageCount) {
      this._reportAttachDiagnostic(job, 0, { reason: 'post_send_images_missing', attachments });
      job.lastImageSendReason = 'post_send_images_missing';
      return false;
    }
    if (check.hasText === true) return true;

    this._reportAttachDiagnostic(job, 0, {
      reason: 'post_send_text_missing',
      attachments,
      detail: 'the sent message carries the image only; resending the task text once in this chat',
    });
    job.postSendTextResent = true;
    const ready = await this._waitReady(job, CORRECTIVE_READY_TIMEOUT_MS);
    if (!ready) {
      job.lastImageSendReason = 'post_send_text_missing';
      return false;
    }
    await this._captureBaseline(job);
    const resend = [
      'The previous message contained only the attached image(s) and no task text.',
      'The image(s) are already attached above; do not ask for them again. The task follows.',
      '',
      text,
    ].join('\n');
    const ok = await this._sendWithRetry(job, resend);
    if (!ok) {
      job.lastImageSendReason = 'post_send_text_missing';
      return false;
    }
    return true;
  }