const jiraReaderController = (() => {
  /* @part state */
  /* @part workflow */
  /* @part issue */
  /* @part actions */
  /* @part messages */
  return { open: openJiraIssue, receive };
})();

const openJiraIssue = jiraReaderController.open;
