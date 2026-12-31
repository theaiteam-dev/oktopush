
THE SCOPE NOTE is in the log. The author wrote it before the first run, before any finding was known. It says what the branch newly does and what it leaves alone. Use it only to judge an answer that says "out of scope" or "it was like that before":
- The problem comes from something the note says the branch newly does: the answer does not stand for that reason, also when the note lists the fix under what it leaves alone. A branch that adds something also owns what can go wrong with it.
- The problem lies in what the branch leaves alone, and the diff agrees: the answer stands, and the failure is `dropped` or `left` as described above.
- The note and the diff disagree: the diff counts. Say so in `why`.
A note that was changed after the first run counts only as it was before.
