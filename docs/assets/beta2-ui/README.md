# Beta.2 UI capture

These screenshots show the actual UI source merged in PR #160 at `132c08a0c1d89d11dff923b44583e9c4bf002af5`, compiled from combined preparation commit `144ded8e50439f942db7859a6c86701ad98bab3d`. UI source files are identical between those commits.

The records in `fixture.json` are entirely synthetic. A passing boundary check, missing shipped-order coverage and pending Human decision illustrate different states; they are not a real execution record or an extension of the README's reproducible proof demo. No controller is read or written. Placeholder hashes are synthetic identities, not delivered commits or log digests.

- `requirements.png`: compact requirement overview, limitations and pending Human outcome.
- `evidence.png`: one selected requirement, criterion/check evidence, optional technical details, log/source links and return.
- Both are unedited 1440 × 1050 browser captures; 135468 and 150139 bytes respectively.

To recapture from this source with Node 24+, install dependencies and compile APOS, then run:

```sh
npm ci
npm run build
APOS_UI_CHROME=/absolute/path/to/chromium node docs/assets/beta2-ui/capture.mjs dist/ui/page-browser.test-support.js
```

The existing browser test harness opens its own ephemeral loopback service and disposable Chromium profile, serves the actual compiled PAGE against the supplied fixture, captures light-mode overview and selected evidence, and closes its own browser/server. It never uses ports 4343/4344/4345, APOS_HOME, Human commands or owner data. Relative times in the UI depend on capture time; recaptures are not promised byte-identical. For a different release SHA, verify UI source identity before reusing these images.
