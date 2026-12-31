# v2.0.0 (2026-12-31): UI/UX redesign + digital library

## New
- Library: Subjects > Books > Chapters > Pages > content blocks, inside the existing Bookshelf. Existing books and journal entries appear as before.
- Block editor: paragraph, H1-H3, bulleted, numbered, checklist, quote, divider, code, callout, link; bold, italic, underline, strikethrough, text colour, highlight; slash menu, markdown shortcuts, drag to reorder, duplicate, undo/redo.
- Autosave with saving / saved status, on-device draft, retry after reconnect, and a choice (keep mine / use other / save copy) when a page was changed elsewhere.
- Outline panel, document map, reading progress, read mode, focus mode, Markdown export per page.
- Search covers subjects, books, chapters, pages, headings and page text, with the full path in results.
- Dashboard: avatar greeting, weekly streak card, daily prompt card with Write / Listen / Share.

## Design
- Soft glass design layer for light and dark. SVG icons replace emoji used as interface icons. Emoji you chose yourself for moods are still shown.

## Fixed
- Calendar view crashed on open (two undefined variables).
- In-app admin header colour picker referenced an unavailable list.
- "Delete all data" and account deletion left mood logs behind.
- Browser Back did not close an open book; Escape did not close the book dialog.
- Theme button icon was overwritten with an emoji.
- A background refresh could clear a new, not yet saved journal entry.
- Quick mood logs were only loaded after going offline and back online, so the Mood screen stayed on "Loading" and the JSON export left them out.
- After sign-out the previous account's screen text stayed in the hidden page.
- App version now reads 2.0.0, with a "What's new" notification for the library.

## Changed files
app/index.html, app/sw.js, admin/pages-a.js, app/css/*, app/js/*, docs/ARCHITECTURE.md, README.md, CHANGES.md

# CHANGES (vs uploaded files)
Only these were edited:
1. app/index.html - additive "UX polish v1": focus rings (2px accent), press feedback, 44px touch targets and 16px inputs on touch devices, tabular numbers, Bangla-safe editor line-height/letter-spacing, long-word wrapping, overscroll containment, global reduced-motion fallback, aria-label from title on icon buttons, aria-live on toast region. app-build bumped to 2026-11-22.1.
2. app/sw.js - VERSION 1.7.0 -> 1.7.1 so installed apps pick up the update.
Renamed from uploads: index_1.html->admin/index.html, index_96bae8.html->app/index.html, sw_1.js->app/sw.js, index_ca52f4.html->checkout/index.html, index_0ad5a6.html->payment/index.html, firestore_rules_1.txt->firestore.rules.
Left out: tmp, tmp_1, tmp_b9e295 (2-byte junk) and firestore_rules.txt (another app's rules).
NOT changed (awaiting decision): gmial.com admin typo (firestore.rules, admin/core.js, app/index.html x2), missing admins rule, admin read access to user journals, placeholders 01XXXXXXXXX and YOUR-DOMAIN.com.
