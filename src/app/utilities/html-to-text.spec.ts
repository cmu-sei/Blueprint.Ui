// Copyright 2026 Carnegie Mellon University. All Rights Reserved.
// Released under a MIT (SEI)-style license. See LICENSE.md in the project root for license information.

import { describe, it, expect } from 'vitest';
import { HtmlToText } from './html-to-text';

describe('HtmlToText.extractContent', () => {
  /**
   * Verifies: the text of the HTML is returned with runs of spaces collapsed, optionally spacing out adjacent elements.
   * Interacts with: HtmlToText.extractContent (DOM span parsing).
   * Data: "<p>Ransom</p><p>note   arrives</p>" with and without element spacing.
   */
  it.each([
    { space: false, text: 'Ransomnote arrives' },
    { space: true, text: 'Ransom note arrives ' },
  ])('extracts text with element spacing $space', ({ space, text }) => {
    expect(
      HtmlToText.extractContent('<p>Ransom</p><p>note   arrives</p>', space),
    ).toBe(text);
  });

  /**
   * Verifies: a result ending in ">" has its last two characters trimmed.
   * Interacts with: HtmlToText.extractContent.
   * Data: escaped text "a -&gt;" whose text content ends with ">".
   */
  it('trims a trailing arrow', () => {
    expect(HtmlToText.extractContent('a -&gt;', false)).toBe('a ');
  });
});

describe('HtmlToText.hasText', () => {
  /**
   * Verifies: HTML counts as having text only when text is left once its tags are dropped.
   * Interacts with: HtmlToText.hasText (DOMParser).
   * Data: empty, null, tags and whitespace only, an image only, a nested script tag, and a paragraph.
   */
  it.each([
    { html: '', has: false },
    { html: null, has: false },
    { html: '<p> </p><br>', has: false },
    { html: '<img src="x">', has: false },
    { html: '<p>Ransom note</p>', has: true },
    { html: '<scr<script>ipt>', has: true },
  ])('says $html has text: $has', ({ html, has }) => {
    expect(HtmlToText.hasText(html)).toBe(has);
  });

  /**
   * Verifies: the HTML is parsed inert, so an event handler in it does not run.
   * Interacts with: HtmlToText.hasText (DOMParser).
   * Data: an image whose error handler would set a window flag.
   */
  it('runs nothing in the HTML', async () => {
    const w = window as unknown as { hasTextRan?: boolean };
    HtmlToText.hasText(
      '<img src="missing.png" onerror="window.hasTextRan = true">',
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(w.hasTextRan).toBeUndefined();
  });
});
