# Front-cover lettering

An internal tester noticed a dark patch behind the title and a pale smudge behind the author credit on a red Christmas cover. Their printed examples put lettering directly onto uninterrupted color. The web and PDF renderers were deliberately painting a softened copy of the artwork behind those two fields.

The title and credit should each choose ink from the lightness of the artwork in their own area. Both stay editable as text. New front-cover illustration briefs should reserve quiet space for them. Existing covers should pick up the rendering change when reopened or exported again.

**Factory check.** Use the same drawing for a book’s front cover and a classic picture page. Export the book and compare the two embedded images. The cover can add typeset text, but the illustration bytes must match. Run `pnpm factory:cover` from the repo root.

| Before | After |
| --- | --- |
| ![A pale rectangle surrounds the author credit](../cover-lettering/before.png) | ![The credit sits directly on the ochre hillside](../cover-lettering/after.png) |

These browser captures use the same illustration from the public sample set. The original renderer failed the image comparison. After removing the cover overlays, the exported illustration passed the byte-for-byte check. Two additional color fixtures exercise Christmas red and turquoise.
