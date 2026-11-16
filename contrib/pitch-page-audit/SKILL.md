---
name: pitch-page-audit
description: Audit and fix a one-page personal sales demo (static HTML, often RTL/Hebrew, deployed on Vercel) before it goes to a prospect. Use when asked to improve, review, QA or polish a pitch page, a "personal demo" page, or a loudlo-<client>.vercel.app style page.
---

# Pitch page audit

A personal demo page is read once, by one person (usually a business owner on a phone),
and decides whether they reply. Every broken image, leaked internal note or contradiction
costs trust. This skill mirrors the page, finds those problems, fixes them in place, and
proves the fix with screenshots.

Never invent facts, reviews, ratings, prices, phone numbers or quotes. If the page is
built on "everything here is sourced", keep it that way: reword placeholders honestly
instead of filling them with made-up content.

## Step 1: Mirror the page

1. Try `curl -sS -o /dev/null -w '%{http_code}' <url>`. If the proxy refuses the host,
   add the exact host to the session environment's allowed hosts (cloud sessions) and retry.
2. Make a work dir in the scratchpad: `site/` and keep an untouched copy in `site-orig/`.
3. Download `index.html`, every CSS file, every local `src`, `href`, `poster` and **each
   `srcset` candidate**, every `url(...)` in CSS, and every file referenced from local JS
   or JSON (audio, `*.json` configs).
4. Record every non-200 response. A `srcset` candidate that 404s is a real bug: the
   browser picks it on some screen densities and shows a broken image.
5. Run `file` on downloaded images. "ASCII text" or "HTML document" means the server
   returned an error page, not an image.

## Step 2: Measure before changing anything

Serve locally (`python3 -m http.server 8765` from `site/`) and run Playwright:

- Viewports: iPhone 13 device preset, 360x800 @2x, 390x844 @1x, 768x1024, 1366x900 @1x.
  Different densities pick different `srcset` files, so test more than one.
- Scroll the full page first so lazy images load, then collect:
  - broken images: `[...document.images].filter(i => i.complete && !i.naturalWidth)`
  - horizontal overflow: `document.documentElement.scrollWidth - innerWidth` (must be 0)
  - HTTP responses >= 400 and console errors
  - total page height on the phone viewport (screens to scroll = height / 844)
- Screenshot every `header, main > section, footer` element at 390px and look at them.

## Step 3: Checklist

Content and trust
- [ ] Internal notes left in the page (`(TODO`, "per X's instructions", names of staff
      talking to each other, stale HTML comments about hosting). Remove them.
- [ ] Placeholders like "a real review will appear here". Reword into a finished,
      honest sentence that explains the flow.
- [ ] Contradictions: a caption, time slot, voice-over script and video title that
      describe the same item must agree. Check JSON voice scripts too, since audio
      can't be regenerated quickly. Change the editable text, not the recorded audio.
- [ ] Every quote still links to its source. Every "illustration" label still present.

Conversion
- [ ] Exactly one primary call to action. Secondary links (ordering, social) must not sit
      next to it as equal-weight buttons.
- [ ] On a phone, the CTA is reachable without scrolling back to the top or bottom.
      If the page is over ~10 screens, add a small sticky CTA that appears after the
      hero and hides when the contact section is visible. It must not cover other
      fixed controls (e.g. a floating mute button).
- [ ] Long repetitive sections (calendars, 20+ cards) fold on phones: first group open,
      the rest collapsed, using `<details open>` in HTML so the no-JS page is unchanged,
      and a small script that collapses on narrow screens only.

Technical
- [ ] Every `srcset` file exists. Generate missing sizes from the largest file with
      Pillow (`Image.LANCZOS`, WEBP quality 80) and keep the declared aspect ratio.
- [ ] `og:image` URL returns 200.
- [ ] No horizontal scroll at 360px.
- [ ] Voice or audio selectors (`targets` in config JSON) still match after HTML edits.

## Step 4: Fix, then re-measure

- Edit with exact, asserted string replacements (a Python script that asserts each
  old string occurs exactly once). Never regex-rewrite the whole file blindly.
- Keep JS as progressive enhancement. The page must read correctly with JS off.
- Re-run Step 2 and report before/after: broken images, overflow, page height in
  screens, and the list of fixes.

## Step 5: Deliver

The user is often on a phone and deploys through Vercel. Ask where the page's source
lives (GitHub repo connected to Vercel is easiest). If it's reachable, commit the
changed files to a branch there. If not, give them:
- a zip of the changed files only (with their paths), and
- a short list saying which file each change touched.

Do not publish the page anywhere public yourself: it carries a real business's name,
photos and contact details.
