
For every `critical` and `warning` also give the fix. The author gets it as a proposal and may do it differently.
- `fix`: the concrete change in one or two sentences: which function, and what it should do instead. The smallest change that removes the problem, in the style of the code around it. No rewrite, no new dependency.
- `test`: the test that would catch the problem: which test file, what it sets up, what it expects. Leave it empty when a test does not belong, for example for a comment or a document.
For a `suggestion` leave both empty.
