/*
 Copyright 2023 Carnegie Mellon University. All Rights Reserved.
 Released under a MIT (SEI)-style license. See LICENSE.md in the
 project root for license information.
*/

export abstract class HtmlToText {
  /** whether HTML has any text once its tags are dropped; it is parsed inert, so nothing in it runs or loads */
  public static hasText(html: string): boolean {
    if (!html) {
      return false;
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent ?? '').trim().length > 0;
  }

  public static extractContent(s, space) {
    var span = document.createElement('span');
    span.innerHTML = s;
    if (space) {
      var children = span.querySelectorAll('*') as NodeListOf<HTMLBaseElement>;
      for (var i = 0; i < children.length; i++) {
        if (children[i].textContent) children[i].textContent += ' ';
        else children[i].innerText += ' ';
      }
    }
    let textString = [span.textContent || span.innerText]
      .toString()
      .replace(/ +/g, ' ');
    if (textString.endsWith('>')) {
      textString = textString.substring(0, textString.length - 2);
    }
    return textString;
  }
}
