# Conversa frontend compatibility verification

The unchanged supplied Package 03B snapshot was tested with its original
`MessagesHubShell.threading.test.js` and reader configuration. That run produced
100 passing tests and two failures, both caused by privacy-substituted folder
labels: the source contains `FictionalPerson00472` and `FictionalPerson00141`
where the original tests expect Open and Closed.

The captured baseline log is `package05-baseline03b-threading.log` in the package
validation evidence. The command ran from the separate `baseline03b/frontend`
directory, without overlaying Package 04/05 application or test changes:

```sh
node ./node_modules/vitest/vitest.mjs run --config vitest.conversa-reader.config.mjs src/components/messages/__tests__/MessagesHubShell.threading.test.js
```

Two additional failures in the first combined source run were different: Package
04 intentionally changed the visible actions from “Open ticket” to “Reply to
email” and from “Archive for everyone” to “Resolve & archive”. Those two tests
passed on the unchanged 03B baseline. The combined-source fixtures now target the
approved actions and continue asserting the same canonical ticket destination
and archive/undo request. They are not classified as baseline failures.

The two folder tests now assert stable folder IDs and exercise the corresponding
rendered button using its configured label, so the privacy transformation does
not prevent testing navigation or acknowledgment. No production label was
rewritten to obtain a passing result. Their read fixture also supplies an actual
visible ticket message position, observed epoch, and explicit successful server
acknowledgment required by Package 05.

## Mobile legacy suite

The full supplied `MobileMessages.test.js` was also run against the combined
source. Its old optimistic-read assertion failed while fake timers were active,
and the cleanup hook then awaited a timer without advancing it. That caused the
combined test runner to stall; it did not establish an application loop. Cleanup
now restores real timers before its asynchronous wait.

Three read fixtures were updated to the approved Package 05 contract: pending
requests retain unread state, an automatic email receipt includes the exact
returned message position and observed read epoch, and a successful server
acknowledgment precedes the local read appearance. The stale refresh test still
proves that an older inbox response cannot restore an acknowledged unread item.
The Unknown Senders category assertion now checks the restricted-review design:
ordinary mobile navigation has no generic Unknown Senders queue, and its old
bookmark resolves to ordinary Email.

After these test-only corrections, all 61 cases passed, including the existing
send, recipient, preview, recovery, and navigation cases. Evidence is retained
as `package05-mobile-legacy-final.log`; the earlier failure evidence remains in
`package05-mobile-legacy-after-cleanup.log`. No application behavior was changed
to make this suite pass.
